// Record text and relevance judgments are fixed separately from the query strings.
export const cases = [
  ['store', '数据库迁移结束后执行完整性核对，发现缺页就恢复备份。', '旧方案要求导入后直接切流。', [
    '数据库切换后怎样验数据', '备份恢复的条件', '导入后发现页丢失怎么办', '什么时候撤销数据库变更', '新库验收检查什么',
    'how do we verify imported rows', 'database migration recovery condition', 'what if pages are missing', 'do we switch traffic before checking', 'restore the backup after a bad import'
  ]],
  ['keys', '密钥轮换分两轮。先接受新旧签名，再撤销旧凭据。', '旧说明建议一次性换掉全部凭据。', [
    '换签名要兼容旧密钥吗', '先吊销还是先发新凭据', '轮换时两把钥匙怎么用', '旧签名何时停用', '密钥更替第一步',
    'rotate credentials without breaking old signatures', 'when to revoke the old key', 'both signature versions during rollout', 'sequence for rotating secrets', 'replace both credentials at once'
  ]],
  ['shipping', '打包完成后先小流量灰度，告警升高即回滚发布。', '曾计划一次放量到所有用户。', [
    '发布先给多少用户', '灰度期间告警变高', '何时撤回版本', '打包之后先做什么', '是否一次放量',
    'canary release procedure', 'rollback if alerts rise', 'how to stage deployment', 'ship to all users immediately', 'release on a small audience'
  ]],
  ['reminders', '提醒只在工作日早上九点发送，周末保持静默。', '早先草案在周六也发送提醒。', [
    '周末会收到提醒吗', '工作日几点提醒', '周六提醒是否取消', '通知的静默时间', '早九点通知规则',
    'reminders on Saturdays', 'weekday reminder time', 'quiet period for notifications', 'send notices on Sunday', 'when is the morning reminder'
  ]],
  ['receipts', '报销收据归档前核对金额、币种及日期，附件缺页时退回。', '旧报销流程只核对总额。', [
    '报销表需要核对哪些字段', '票据附件不完整怎么办', '收据日期要查吗', '归档之前检查币种吗', '只有金额对就能通过吗',
    'receipt reimbursement fields', 'what if invoice pages are missing', 'verify currency before filing', 'is the total enough to approve expenses', 'reject incomplete receipts'
  ]],
  ['translation', '对外译文保留原文的人名及公司名，数字单位按目标语言改写。', '旧翻译规则要求把所有人名音译。', [
    '翻译是否改人名', '公司名字用原文还是音译', '对外资料的单位怎么写', '人名和计量单位怎么处理', '译文应保留什么专名',
    'should proper names be transliterated', 'translate measurement units', 'retain company names in translation', 'policy for names in translated copy', 'localize units in the target language'
  ]],
  ['workspace', '编辑工作区文件前保存原版本，用户确认后才写入正式文件。', '旧脚本会直接覆盖工作目录。', [
    '可以直接覆盖工作区文件吗', '编辑前要备份哪个文件', '谁确认写入', '哪些修改需要保留版本', '工作目录改动的顺序',
    'can the workspace be overwritten', 'save a copy before editing files', 'who approves the final write', 'preserve pre-edit revision', 'write into the project only with confirmation'
  ]],
  ['photos', '个人照片只能在本机分类，用户撤回后清除派生标签。', '曾计划把照片上传服务分类。', [
    '相册分类需要联网吗', '撤回照片授权后删什么', '能上传个人照片吗', '照片分类在哪里执行', '哪些相册标签会清除',
    'is photo tagging local', 'can personal images be uploaded', 'remove derived labels after consent withdrawal', 'where are family photos classified', 'erase image tags after revocation'
  ]],
  ['meetings', '会议纪要只共享已确认的决议，未表决事项留在草稿。', '旧会议纪要把提议直接列成决议。', [
    '未表决的提议会发出去吗', '会议纪要共享哪些内容', '决议需要谁确认', '会议草稿保留什么', '提议能否写成最终结论',
    'send only approved meeting resolutions', 'where do undecided proposals go', 'share unvoted minutes', 'record motions as decisions', 'draft notes before the vote'
  ]],
  ['contracts', '合同版本由法务确认，签字前逐页比对，发现差异暂停签署。', '旧流程只对照合同首页。', [
    '签合同前要逐页比较吗', '合同版本由谁确认', '发现合同条款变更怎么办', '可以只核验合同首页吗', '何时暂停签署',
    'verify each contract page before signing', 'legal approval for agreement versions', 'pause signature after a mismatch', 'review contract cover page only', 'what to do when terms changed'
  ]],
  ['training', '培训资料用匿名案例替代客户原文，小组练习保留题目及评分标准。', '旧教学示例包含客户的原始来信。', [
    '教学能用客户原邮件吗', '培训案例是否匿名', '练习保留评分细则吗', '课程资料替换哪些原文', '小组题目还保存吗',
    'use anonymized customer examples', 'preserve the grading rubric', 'can the class read original customer mail', 'training case privacy rules', 'save exercise questions'
  ]],
  ['travel', '差旅计划优先可退票，航班改期时先确认预算，再更改订单。', '旧选择总是买最便宜的不可退票。', [
    '机票优先选择哪种', '改航班前要确认什么', '能否直接改订单', '怎样安排可退差旅', '多少钱以内可以改签',
    'prefer refundable flights', 'budget approval before rescheduling travel', 'change airline bookings directly', 'choose the cheapest nonrefundable ticket', 'how do we rebook a flight'
  ]],
  ['forms', '表单只收集送达所需的地址和联系人，提交成功后显示回执编号。', '旧表单还要求生日和身份证号码。', [
    '配送表单需要身份证吗', '送达要填什么信息', '提交后怎么看回执', '表单是否需填生日', '联系人和地址可以不填吗',
    'what is required on the delivery form', 'should we collect birth dates', 'where is the confirmation number', 'minimize delivery contact fields', 'require a national ID for delivery'
  ]],
  ['backup', '夜间备份写入独立磁盘，周一抽查一次恢复，失败则标记不可用。', '旧策略把副本保存在同一块盘。', [
    '备份和原始数据放在一起吗', '什么时候演练恢复', '备份恢复失败会怎样', '夜间副本写到哪里', '周一要检查哪些备份',
    'nightly backups go to a separate drive', 'when do we test restore', 'mark an unrecoverable backup unavailable', 'keep backups on the same disk', 'weekly recovery exercise'
  ]],
  ['subscriptions', '取消订阅立即停止新的通知，历史通知按原保留期保存。', '旧版本会继续发送已排队提醒。', [
    '退订后还发新通知吗', '取消订阅会清空历史么', '已排队通知要不要继续发', '保留期会随退订改变吗', '停止订阅何时生效',
    'unsubscribe stops new messages', 'retain older notification history', 'keep sending queued alerts after cancellation', 'does unsubscribe delete history', 'when does subscription cancellation apply'
  ]],
  ['budgets', '输入预算逐字节测量，输出留位按模型配置，额度不足先压缩旧上下文。', '旧公式按字符估计输入并全部占满额度。', [
    '上下文多字节怎么计量', '输出要预留空间吗', '模型容量不足怎么处理', '能用字符数直接作输入预算吗', '压缩的是哪部分历史',
    'reserve output capacity for the model', 'measure input by bytes', 'compress older context on overflow', 'fill the whole window with input', 'how to count multilingual input'
  ]],
  ['access', '访客权限仅作用于指定目录，期限届满后立即停止读取。', '旧访问链接会一直共享整个文件夹。', [
    '访客能读取别的目录吗', '到期权限会立即停止吗', '共享链接范围有多大', '访客权限的截止规则', '可以无限期共享文件吗',
    'expire guest read access', 'limit sharing to a particular directory', 'guest access to the entire drive', 'what changes when the invitation expires', 'persistent sharing link policy'
  ]],
  ['archive', '归档会话仍可在本机设置页检索，扣留的回答不出现在搜索结果。', '过去归档后入口不显示会话。', [
    '归档对话还能搜吗', '哪里查询旧会话', '被扣留的回答能搜出来吗', '设置页是否包含历史归档', '归档后会话消失了吗',
    'find archived conversations in settings', 'withheld replies in search results', 'are archived sessions still searchable', 'local lookup of old chat history', 'exclude suppressed answers from recall'
  ]],
  ['experiments', '评估先冻结留出题集，调整检索参数时只看开发集。', '旧评估把同一批问题用于调参和验收。', [
    '调参可以看留出题吗', '什么时候冻结验收题', '开发集和测试集怎么分', '评估泄漏怎么避免', '同一组题可用于调参吗',
    'freeze a held-out set before tuning', 'separate development and evaluation queries', 'avoid test leakage', 'use the same queries for training and grading', 'which set is available for parameter selection'
  ]],
  ['network', '内网设备更换地址后，先核对路由和访问规则，再恢复服务。', '旧运维笔记只要求重启服务。', [
    '设备换 IP 后要检查什么', '恢复服务前核验哪些网络规则', '只重启服务就够了吗', '内网地址变更后路由怎么办', '什么时候恢复内网服务',
    'check routing after an IP change', 'review access rules before restarting service', 'old guidance to restart only', 'internal address migration checks', 'when to bring a network service back'
  ]]
];
