// Search the existing settings routes using the words people use for their capabilities.
const aliases = {
  profile: '个人 资料 头像 名字 用量 仪表盘 统计 热力图 token 费用 预算 花费 账单 身份 偏好 个性化',
  settings: '常规 外观 主题 深色 浅色 动效 桌面宠物 ORB 开机 启动 退出 桌面偏好',
  models: 'API AgentArts 运行时 网关 密钥 模型 视觉 截图 主模型 子模型 观测 AK SK 思考',
  capabilities: 'MCP Skills 技能 插件 能力 28图 工作流 目录 workflow catalog',
  dashboard: '看板 趋势 汇总 周期 花销 邮件 时间',
  connections: '连接器 邮件 日历 订阅 待办 提醒 简报 浏览器 代理 OpenCLI Chrome Edge VPS 云电脑 远端执行器 SSH DeskDive Skydive 屏幕标注 桌面操控 电脑操控 WindowsHost',
  authorizations: '授权 审批 安全 权限 沙箱 电脑 操控 工人 本机 窗口观察',
  tasks: '进度 执行 Evidence 证据 任务',
  activity: '活动 持续责任 时间线 撤销 为什么 它替我做了什么',
  worktrees: '工作树 分支 工作文件夹',
  workspace: '工作文件夹 工作区 环境',
  usage: '用量 计费 预算 额度 上限 费用 降级 暂停',
  memory: '知识 笔记 记忆',
  voice: '麦克风 语音 实时语音 听写 唤醒',
  notifications: '通知 主动监控 提醒 安静时段 汇总 风险 自主',
  appearance: '外观 主题 深色 浅色 动效 玻璃',
  pets: '桌面宠物 悬浮球 形态 ORB 粒子 伙伴 状态预览',
  briefing: '简报 日报 日程 审批 早上',
  shortcuts: '热键 快捷键',
};

export function matchesSettingSearch(page, label, query) {
  const words = String(query).trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const text = `${label} ${page} ${aliases[page] ?? ''}`.toLocaleLowerCase();
  return words.every(word => text.includes(word));
}
