import {openStorage} from '@personal-agent/storage';

const migrations = [{version:1,sql:`
  CREATE TABLE history_owner (
    namespace TEXT PRIMARY KEY, epoch INTEGER NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('disabled','running','paused'))
  ) STRICT;
  CREATE TABLE history_progress (
    namespace TEXT NOT NULL, session TEXT NOT NULL, revision TEXT NOT NULL,
    cursor TEXT NOT NULL, complete INTEGER NOT NULL, updated INTEGER NOT NULL,
    PRIMARY KEY(namespace,session)
  ) STRICT;
  CREATE TABLE history_messages (
    namespace TEXT NOT NULL, session TEXT NOT NULL, message TEXT NOT NULL, pass TEXT NOT NULL,
    digest TEXT NOT NULL, sealed BLOB NOT NULL, UNIQUE(namespace,session,message)
  ) STRICT;
  CREATE INDEX history_messages_namespace ON history_messages(namespace);
`}];

export type HistoryIndexMode = 'disabled' | 'running' | 'paused';
export function openHistoryIndexStore(path:string,namespace:string) {
  const db = openStorage(path,migrations);
  const owner = db.prepare('SELECT epoch,mode FROM history_owner WHERE namespace=?');
  const transaction = <T>(action:()=>T):T => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  let epoch:number;
  try {
    db.exec('PRAGMA secure_delete=ON; PRAGMA busy_timeout=100;');
    epoch=transaction(()=>{
      const previous=owner.get(namespace)?.epoch as number|undefined;
      const next=(previous??0)+1;
      db.prepare(`INSERT INTO history_owner VALUES (?,?,'disabled')
        ON CONFLICT(namespace) DO UPDATE SET epoch=excluded.epoch`).run(namespace,next);
      return next;
    });
  } catch (error) {db.close();throw error;}
  function mode():HistoryIndexMode {
    const row=owner.get(namespace);
    if(row?.epoch!==epoch)throw Error('History index owner changed');
    return row.mode as HistoryIndexMode;
  }
  function setMode(next:HistoryIndexMode) {
    transaction(()=>{
      mode();
      db.prepare('UPDATE history_owner SET mode=? WHERE namespace=?').run(next,namespace);
    });
  }
  const progress=db.prepare('SELECT revision,cursor,complete,updated FROM history_progress WHERE namespace=? AND session=?');
  const page=db.prepare('SELECT rowid,session,message,digest,sealed FROM history_messages WHERE namespace=? AND rowid>? ORDER BY rowid LIMIT ?');
  const row=db.prepare('SELECT digest FROM history_messages WHERE namespace=? AND session=? AND message=?');
  const upsert=db.prepare(`INSERT INTO history_messages VALUES (?,?,?,?,?,?)
    ON CONFLICT(namespace,session,message) DO UPDATE SET pass=excluded.pass,digest=excluded.digest,sealed=excluded.sealed`);
  const seen=db.prepare('UPDATE history_messages SET pass=? WHERE namespace=? AND session=? AND message=? AND digest=?');
  const setProgress=db.prepare(`INSERT INTO history_progress VALUES (?,?,?,?,?,?)
    ON CONFLICT(namespace,session) DO UPDATE SET revision=excluded.revision,cursor=excluded.cursor,complete=excluded.complete,updated=excluded.updated`);
  const deleteSession=db.prepare('DELETE FROM history_messages WHERE namespace=? AND session=?');
  const deleteProgress=db.prepare('DELETE FROM history_progress WHERE namespace=? AND session=?');
  return {
    mode,setMode,
    progress(session:string) {
      mode();
      return progress.get(namespace,session) as {revision:string;cursor:string;complete:number;updated:number}|undefined;
    },
    page(cursor:number,limit:number) {
      if(mode()==='disabled')return [];
      return page.all(namespace,cursor,limit) as {rowid:number;session:string;message:string;digest:string;sealed:Uint8Array}[];
    },
    digest(session:string,message:string) {
      return row.get(namespace,session,message)?.digest as string|undefined;
    },
    invalidate(session:string) {
      transaction(()=>{
        mode();
        deleteSession.run(namespace,session);
        deleteProgress.run(namespace,session);
      });
    },
    commit(input:{session:string;revision:string;cursor:string;complete:boolean;at:number;
      messages:readonly {id:string;digest:string;sealed?:Uint8Array}[]}) {
      transaction(()=>{
        if(mode()!=='running')throw Error('History index is paused');
        for(const message of input.messages) {
          if(message.sealed)upsert.run(namespace,input.session,message.id,input.revision,message.digest,message.sealed);
          else if(seen.run(input.revision,namespace,input.session,message.id,message.digest).changes!==1)
            throw Error('History index row changed');
        }
        if(input.complete)db.prepare('DELETE FROM history_messages WHERE namespace=? AND session=? AND pass<>?')
          .run(namespace,input.session,input.revision);
        setProgress.run(namespace,input.session,input.revision,input.cursor,Number(input.complete),input.at);
      });
    },
    prune(sessions:readonly string[]) {
      transaction(()=>{
        if(mode()!=='running')return;
        const current=new Set(sessions);
        for(const row of db.prepare(`SELECT session FROM history_progress WHERE namespace=?
          UNION SELECT session FROM history_messages WHERE namespace=?`).all(namespace,namespace)) {
          if(current.has(row.session as string))continue;
          deleteSession.run(namespace,row.session!);
          deleteProgress.run(namespace,row.session!);
        }
      });
    },
    clear() {
      transaction(()=>{
        mode();
        db.prepare("UPDATE history_owner SET mode='disabled' WHERE namespace=?").run(namespace);
        db.prepare('DELETE FROM history_messages WHERE namespace=?').run(namespace);
        db.prepare('DELETE FROM history_progress WHERE namespace=?').run(namespace);
      });
      return db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy===0;
    },
    close(){db.close();}
  };
}
