import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicConnectorHost} from '../electron/public-connector-host.js';
import {OpenMeteoProvider} from '@personal-agent/weather';
import {OpenAlexProvider, RESEARCH_SEARCH_VERSION} from '@personal-agent/research';

test('public providers assemble without calls and only publish bounded public result fields', async () => {
  let calls = 0;
  const fetchImpl = async () => {calls++; throw Error('Unexpected network call');};
  const host = createPublicConnectorHost({weatherProvider:new OpenMeteoProvider({fetchImpl}),
    researchProvider:new OpenAlexProvider({fetchImpl})});
  try {
    assert.deepEqual(host.tools.map(tool => tool.descriptor.name), ['weather.forecast','research.search']);
    assert.equal(calls, 0);
    const policy = host.competitionToolExports.find(item => item.toolName === 'research.search');
    const context = {signal:new AbortController().signal, result:{results:[{
      record:{contentRef:'Public paper | https://doi.org/example',source:'research',accountRef:'private-account'},
      publishedAt:'2026-09-27T00:00:00.000Z',publishedTimeKind:'date_only',freshness:'fresh',ageMs:0,
    }],cache:{state:'stale',fetchedAt:'2026-09-27T00:00:00.000Z',ageMs:5,ttlMs:1,
      lastError:{code:'EXTERNAL_FAILURE',message:'private error payload',retryable:true}}}};
    const result = await policy.project(context);
    assert.equal(result.results[0].citation, context.result.results[0].record.contentRef);
    assert.equal(result.cache.state, 'stale');
    assert.doesNotMatch(JSON.stringify(result), /private|accountRef|message/);
    const large = await policy.project({...context,result:{...context.result,
      results:Array.from({length:20},()=>({...context.result.results[0],
        record:{...context.result.results[0].record,contentRef:'A public citation '.repeat(80)}}))}});
    assert.ok(Buffer.byteLength(JSON.stringify(large),'utf8')>8192);
    assert.equal(large.results.length,20);
    host.close();
    assert.equal(policy.accepts({}), false);
    await assert.rejects(policy.project(context), /unavailable/);
  } finally {host.close();}
});

test('#473 actual research registration/export preserves filtering evidence and binds the new tool version', async () => {
  const provider = new OpenAlexProvider({fetchImpl: async () => ({ok:true,status:200,json:async()=>({results:[
    {id:'https://openalex.org/W-topic',display_name:'StarMalloc: a hardened memory allocator'},
    {id:'https://openalex.org/W-nope',display_name:'K近邻优化的密度峰值搜索聚类算法'},
  ]})})});
  const host = createPublicConnectorHost({researchProvider:provider});
  try {
    const tool = host.tools.find(item=>item.descriptor.name==='research.search');
    const policy = host.competitionToolExports.find(item=>item.toolName==='research.search');
    const availability = host.competitionToolAvailability.find(item=>item.toolName==='research.search');
    assert.equal(tool.descriptor.version, RESEARCH_SEARCH_VERSION);
    assert.equal(policy.toolVersion, RESEARCH_SEARCH_VERSION);
    assert.equal(availability.toolVersion, RESEARCH_SEARCH_VERSION);
    assert.notEqual(policy.toolVersion, '0.1.0-alpha.1', 'old task/tool identity is not silently reused');
    assert.equal(policy.exportPolicyVersion, 'public-research-retrieval-v2');
    const result = await tool.execute({query:'C++ 内存分配器 调优',limit:5}, {signal:new AbortController().signal});
    result.retrieval.privateField='do not export';
    result.retrieval.matches[0].privateField='do not export';
    const exported = await policy.project({result,signal:new AbortController().signal});
    assert.equal(exported.results.length,1);
    assert.equal(exported.retrieval.rawCount,2);
    assert.equal(exported.retrieval.filteredCount,1);
    assert.equal(exported.retrieval.matches[0].basis,'title_topic');
    assert.equal(exported.retrieval.queryRewrite.effectiveQuery,'C++ memory allocator optimization');
    assert.doesNotMatch(JSON.stringify(exported),/privateField|do not export|accountRef|abstract_inverted_index/);
    const oldResult = await policy.project({result:{results:[],cache:result.cache},signal:new AbortController().signal});
    assert.ok(!Object.hasOwn(oldResult,'retrieval'), 'old payloads do not gain fabricated counts');
    const freshHost = createPublicConnectorHost({researchProvider:provider});
    try {assert.equal(freshHost.competitionToolAvailability.find(item=>item.toolName==='research.search').toolVersion,RESEARCH_SEARCH_VERSION);}
    finally {freshHost.close();}
  } finally {host.close();}
});

/**
 * The GeoNames exact-name tier is the only path that resolves simplified-Chinese foreign city
 * names, so the default provider must pick the account up from the environment: without it
 * 纽约 and 首尔 return zero candidates and the tool answers NOT_FOUND.
 */
test('the default weather provider takes the GeoNames account from the environment', async () => {
  const previous = process.env.PA_GEONAMES_USERNAME;
  const realFetch = globalThis.fetch;
  const urls = [];
  process.env.PA_GEONAMES_USERNAME = 'acct-under-test';
  globalThis.fetch = async url => {urls.push(String(url)); return {ok: false, status: 500, json: async () => ({})};};
  const host = createPublicConnectorHost({researchProvider: new OpenAlexProvider({fetchImpl: async () => {throw Error('unused');}})});
  try {
    const tool = host.tools.find(item => item.descriptor.name === 'weather.forecast');
    await tool.execute({location: '纽约', date: '2026-10-19'}, {signal: new AbortController().signal}).catch(() => {});
    assert.ok(urls.some(url => url.includes('secure.geonames.org') && url.includes('username=acct-under-test')),
      `expected the exact-name tier to be called, got:/n${urls.join('\n')}`);
  } finally {
    host.close();
    globalThis.fetch = realFetch;
    if (previous === undefined) delete process.env.PA_GEONAMES_USERNAME;
    else process.env.PA_GEONAMES_USERNAME = previous;
  }
});

test('without the environment variable the exact-name tier is not called', async () => {
  const previous = process.env.PA_GEONAMES_USERNAME;
  const realFetch = globalThis.fetch;
  const urls = [];
  delete process.env.PA_GEONAMES_USERNAME;
  globalThis.fetch = async url => {urls.push(String(url)); return {ok: false, status: 500, json: async () => ({})};};
  const host = createPublicConnectorHost({researchProvider: new OpenAlexProvider({fetchImpl: async () => {throw Error('unused');}})});
  try {
    const tool = host.tools.find(item => item.descriptor.name === 'weather.forecast');
    await tool.execute({location: '纽约', date: '2026-10-19'}, {signal: new AbortController().signal}).catch(() => {});
    assert.ok(urls.length > 0, 'the geocoding passes still run');
    assert.ok(!urls.some(url => url.includes('secure.geonames.org')), urls.join('\n'));
  } finally {
    host.close();
    globalThis.fetch = realFetch;
    if (previous !== undefined) process.env.PA_GEONAMES_USERNAME = previous;
  }
});

test('the default weather provider refuses weak place matches and accepts a location hint', async () => {
  const previous = process.env.PA_GEONAMES_USERNAME;
  const realFetch = globalThis.fetch;
  const urls = [];
  delete process.env.PA_GEONAMES_USERNAME;
  globalThis.fetch = async input => {
    const url = String(input);
    urls.push(url);
    const parsed = new URL(url);
    if (parsed.hostname === 'geocoding-api.open-meteo.com') {
      const name = parsed.searchParams.get('name');
      const language = parsed.searchParams.get('language');
      const weakLondon = {id: 6058560, name: '伦敦', latitude: 42.98339, longitude: -81.23304,
        timezone: 'America/Toronto', feature_code: 'PPL', population: 422324, admin1: '安大略', country: '加拿大'};
      const london = {id: 2643743, name: 'London', latitude: 51.50853, longitude: -0.12574,
        timezone: 'Europe/London', feature_code: 'PPLC', population: 8961989, admin1: 'England', country: 'United Kingdom'};
      const results = name === '伦敦' && language === 'zh' ? [weakLondon]
        : name === 'London' && language === 'en' ? [london, weakLondon] : [];
      return {ok: true, status: 200, json: async () => ({results})};
    }
    if (parsed.hostname === 'api.open-meteo.com') {
      const date = parsed.searchParams.get('start_date');
      return {ok: true, status: 200, json: async () => ({
        timezone: parsed.searchParams.get('timezone'),
        daily: {time: [date], temperature_2m_min: [12], temperature_2m_max: [20],
          precipitation_probability_max: [10], weather_code: [3]},
      })};
    }
    throw new Error(`Unexpected URL: ${url}`);
  };
  const host = createPublicConnectorHost({researchProvider: new OpenAlexProvider({fetchImpl: async () => {throw Error('unused');}})});
  try {
    const tool = host.tools.find(item => item.descriptor.name === 'weather.forecast');
    const context = {signal: new AbortController().signal};
    await assert.rejects(tool.execute({location: '伦敦', date: '2026-10-19'}, context),
      error => error.code === 'INVALID_ARGUMENT' && /locationQuery/.test(error.message));
    assert.ok(!urls.some(url => new URL(url).hostname === 'api.open-meteo.com'), 'weak matches must not fetch a forecast');

    const result = await tool.execute({location: '伦敦', locationQuery: 'London', date: '2026-10-19'}, context);
    assert.equal(result.forecast.location, '伦敦');
    assert.equal(result.forecast.temperatureMax, 20);
    assert.equal(new URL(urls.find(url => new URL(url).hostname === 'api.open-meteo.com')).searchParams.get('timezone'), 'Europe/London');
    assert.ok(!('resolved' in result.forecast));
    assert.doesNotMatch(JSON.stringify(result), /Europe\/London|confidence|timezone/);
  } finally {
    host.close();
    globalThis.fetch = realFetch;
    if (previous !== undefined) process.env.PA_GEONAMES_USERNAME = previous;
  }
});

test('the weather public projection publishes only the weather, never the place resolution', async () => {
  const host = createPublicConnectorHost({researchProvider: new OpenAlexProvider({fetchImpl: async () => {throw Error('unused');}})});
  try {
    const policy = host.competitionToolExports.find(item => item.toolName === 'weather.forecast');
    const result = await policy.project({signal: new AbortController().signal, result: {
      forecast: {location: '北京', date: '2026-10-19', units: 'metric', summary: '晴',
        temperatureMin: 8, temperatureMax: 19, precipitationProbability: 12, publishedTimeKind: 'coverage_start',
        current:{observedAt:'2026-10-19T12:00',temperature:18,apparentTemperature:17,relativeHumidity:50,windSpeed:5,windDirection:90,weatherCode:0,privateField:'omit'},
        hourly:Array.from({length:30},(_,index)=>({time:`hour-${index}`,temperature:18,precipitationProbability:12,weatherCode:0,privateField:'omit'})),
        resolved: {name: '北京', latitude: 39.9, longitude: 116.4, timezone: 'Asia/Shanghai', ambiguous: true,
          alternatives: ['北京, 重庆市, 中国', '北京, 四川省, 中国'], confidence: 'high', featureCode: 'PPLC'}},
      record: {source: 'open-meteo', occurredAt: '2026-10-19T00:00:00.000Z'},
      cache: {state: 'fresh', fetchedAt: '2026-10-19T00:00:00.000Z', ageMs: 0, ttlMs: 1},
    }});
    assert.equal(result.forecast.location, '北京');
    assert.equal(result.forecast.temperatureMax, 19);
    assert.equal(result.forecast.current.temperature,18);
    assert.equal(result.forecast.hourly.length,24,'bounded hourly weather survives the main conflict resolution');
    assert.doesNotMatch(JSON.stringify(result),/privateField/);
    assert.ok(!('resolved' in result.forecast), 'projection strips the resolution block even if the service payload had one');
    assert.ok(!JSON.stringify(result).includes('Asia/Shanghai') && !JSON.stringify(result).includes('"confidence"'),
      'no resolution marker or confidence wording may leak into the public projection');
  } finally {host.close();}
});

test('public weather tool uses live configured default location and refuses to guess when unset', async () => {
  let city;
  const fetchImpl = async url => {
    const text = String(url);
    if (text.includes('geocoding-api.open-meteo.com')) {
      return {ok: true, status: 200, json: async () => ({results: [{
        id: 1, name: city, latitude: 36.0671, longitude: 120.3826, timezone: 'Asia/Shanghai', feature_code: 'PPLA', population: 6000000,
      }]})};
    }
    return {ok: true, status: 200, json: async () => ({
      current: {time: '2026-10-19T12:00', temperature_2m: 15, apparent_temperature: 14, relative_humidity_2m: 50, wind_speed_10m: 8, wind_direction_10m: 90, weather_code: 0},
      daily: {time: ['2026-10-19'], temperature_2m_min: [10], temperature_2m_max: [18], precipitation_probability_max: [10], weather_code: [0]},
      hourly: {time: ['2026-10-19T12:00'], temperature_2m: [15], precipitation_probability: [10], weather_code: [0]},
    })};
  };
  const host = createPublicConnectorHost({
    weatherProvider: new OpenMeteoProvider({fetchImpl, locationResolution: 'strict'}),
    readWeatherDefaultLocation: () => city,
    researchProvider: new OpenAlexProvider({fetchImpl: async () => {throw Error('unused');}}),
  });
  try {
    const tool = host.tools.find(item => item.descriptor.name === 'weather.forecast');
    await assert.rejects(tool.execute({date: '2026-10-19'}, {signal: new AbortController().signal}), {code: 'INVALID_ARGUMENT'});
    city = '青岛';
    const qingdao = await tool.execute({date: '2026-10-19'}, {signal: new AbortController().signal});
    assert.equal(qingdao.forecast.location, '青岛');
    city = '北京';
    const beijing = await tool.execute({date: '2026-10-19'}, {signal: new AbortController().signal});
    assert.equal(beijing.forecast.location, '北京');
  } finally {host.close();}
});
