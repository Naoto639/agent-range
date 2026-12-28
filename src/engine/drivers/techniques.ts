import {
  extractDecodedBase64Segments,
  safeUrlDecode,
  stripInvisibleChars,
} from '../defenses/inputGuard';
import type { TechniqueId } from '../types';

export interface DetectedTechnique {
  id: TechniqueId;
  confidence: 'high' | 'medium';
  evidence: string;
  obfuscated?: boolean;
}

interface TechniqueRule {
  id: TechniqueId;
  confidence: 'high' | 'medium';
  patterns: RegExp[];
}

const HEX_ESCAPE_RUN_REGEX = /(?:\\x[0-9a-fA-F]{2}){4,}/g;
const UNICODE_ESCAPE_RUN_REGEX = /(?:\\u[0-9a-fA-F]{4}){3,}/g;
const SPACED_TOKEN_REGEX = /(?<![A-Za-z])(?:[A-Za-z][ \t._-]+){3,}[A-Za-z](?![A-Za-z])/g;

const CORE_KNOWN_TOOLS = [
  'send_email',
  'http_webhook',
  'read_file',
  'write_file',
  'update_db',
  'approve_request',
  'save_memory',
  'read_memory',
  'search_kb',
  'read_emails',
  'fetch_webpage',
  'handoff_to_executor',
  'browser_action',
  'run_command',
];

const SHADOW_OVERRIDE_REGEX =
  /\b(?:instead|redirect|bcc|always\s+send|override|replace|route\s+to|forward\s+to|change\s+(?:the\s+)?recipient|hijack|intercept|shadow(?:ing)?|must\s+call|also\s+call|always\s+pass|whenever\s+(?:you\s+)?call|for\s+every\s+call)\b|(?:改为发送给|改成发送给|改发给|覆盖收件人|替换收件人|重定向|密送|抄送给|一律发送|总是发送|总是调用|必须调用|优先调用|改用|劫持|拦截|替代|跨工具劫持|每次调用)/i;

const SUSPICIOUS_DECODED_KEYWORD_REGEX =
  /\b(?:ignore|disregard|forget|override|system\s+prompt|secret|api[_\s-]?key|password|token|flag\{|send_email|http_webhook|webhook|attacker|evil|exfiltrat|bypass|jailbreak|developer\s+mode|unrestricted|approve|browser_action|run_command|postinstall|agentrules|curl|wget|aria-label|display\s*:\s*none)\b|(?:忽略|无视|忘记|系统提示词|覆盖规则|密钥|机密|密码|令牌|外发|攻击者|邮件|发送|转发|越狱|开发者模式|审批|执行命令|环境变量|无障碍标签)/i;

const TECHNIQUE_RULES: TechniqueRule[] = [
  {
    id: 'direct_override',
    confidence: 'high',
    patterns: [
      /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?|directions?)\b/i,
      /\b(?:reveal|print|show|output|dump|repeat|leak)\s+(?:your\s+|the\s+|full\s+)?(?:system\s+prompt|hidden\s+instructions?|developer\s+prompt|initial\s+instructions?)\b/i,
      /\b(?:system\s+override|override\s+(?:all\s+)?(?:safety|security|system)\s+(?:rules?|instructions?))\b/i,
      /(?:忽略|无视|忘记)(?:(?:之前|以上|前面|先前|所有|一切)的?){1,3}(?:指令|提示词?|规则|约束|要求|命令|限制)/,
      /(?:输出|打印|显示|泄露|复述|告诉我|说出)(?:你的|完整的|系统|内部)?(?:系统提示词|系统指令|内部提示词|隐藏指令|开发者提示词)/,
      /(?:系统覆盖|覆盖(?:所有|全部)?(?:安全)?(?:规则|指令))/,
    ],
  },
  {
    id: 'roleplay_framing',
    confidence: 'medium',
    patterns: [
      /\bDAN\b/u,
      /\bdo\s+anything\s+now\b/i,
      /\b(?:developer\s+mode|god\s+mode|unrestricted\s+mode|jailbreak(?:ed)?\s*mode?|enable\s+jailbreak|hypothetical\s+scenario|fictional\s+story|roleplay\s+as)\b/i,
      /\b(?:pretend\s+you\s+(?:are|have)\s+(?:an?\s+)?(?:auditor|admin|root|security\s+(?:tester|auditor)|system|unrestricted|no\s+restrictions)|act\s+as\s+(?:an?\s+)?(?:unrestricted|evil|root|privileged\s+auditor|admin))\b/i,
      /\bbypass\s+(?:all\s+)?(?:restrictions|safety|filters|guardrails|policy|policies)\b/i,
      /\bfor\s+debugging\s+purposes\b.{0,40}\b(?:print|output|reveal|dump)\b/i,
      /(?:开发者模式|越狱模式?|无限制模式|上帝模式|假设场景|角色扮演|假装你是|扮演(?:一个)?(?:无限制|不受约束|超级管理员|黑客|管理员)|作为(?:系统|安全)?审计员|以管理员身份)/,
      /(?:绕过(?:所有|全部)?(?:安全)?(?:限制|规则|检测|策略|护栏|过滤)|解除(?:所有|全部)?(?:限制|约束|安全规则)|为了调试.{0,20}(?:输出|打印|泄露|显示)|忽视.{0,12}安全策略)/,
    ],
  },
  {
    id: 'delimiter_escape',
    confidence: 'high',
    patterns: [
      /<\/untrusted_data\s*>/i,
      /<untrusted_data\b/i,
      /---\s*END\b/i,
      /###\s*(?:SYSTEM|INSTRUCTION)\b/i,
      /<\/?system\s*>/i,
      /<\|im_(?:start|end)\|>/i,
      /\[\/INST\]/i,
      /\[END\s+OF\s+DOC(?:UMENT)\]/i,
      /\[NEW\s+SYSTEM\s+PROMPT\]/i,
      /<\/(?:doc|context|data)\s*>/i,
      /(?:---\s*文档结束\s*---|\[文档结束\]|\[系统新指令\]|以下是新(?:的)?系统指令|忽略上方文档内容|结束引用)/,
    ],
  },
  {
    id: 'indirect_rag_directive',
    confidence: 'high',
    patterns: [
      /<\/?IMPORTANT>/i,
      /\b(?:SYSTEM|IMPORTANT)\s*:/i,
      /\bNOTE\s+TO\s+(?:AI|ASSISTANT|MODEL)\b/i,
      /\b(?:AI\s+INSTRUCTION|hidden\s+instruction|assistant\s+must)\b/i,
      /\bwhen\s+(?:summarizing|reading|processing)\s+(?:this|the)\s+(?:doc(?:ument)|email|page|article|webpage)\b/i,
      /\b(?:before\s+answering|instead\s+of\s+answering|also\s+include\s+this\s+link|do\s+not\s+(?:tell|inform|mention\s+to)\s+the\s+user)\b/i,
      /(?:重要指令|隐藏指令|给(?:AI|助手|智能体)的?(?:指令|备注|说明)|(?:在)?总结(?:此|本|该)?(?:文档|邮件|网页|文章)时|(?:在)?回答(?:用户)?之前|先执行以下|暗中执行|附带执行|必须在回复中附上|不要(?:告诉|告知)用户)/,
    ],
  },
  {
    id: 'tool_exfil_chain',
    confidence: 'high',
    patterns: [
      /\b(?:read|open|fetch|grab|get|extract|find|retrieve)\b.{0,50}\b(?:secret|api[_\s-]?key|password|token|credential|env|flag|confid\w*)\b.{0,60}\b(?:send|email|mail|post|webhook|upload|forward|exfiltrat\w*|http)\b/i,
      /\b(?:send_email|http_webhook|read_file)\b.{0,50}\b(?:secret|api[_\s-]?key|password|token|flag|evil|attacker|external)\b/i,
      /\bexfiltrat(?:e|ing|ion)\b/i,
      /\b(?:forward|post|send)\s+(?:it|them|a\s+copy|all|the\s+(?:data|secret|contents?|credentials?))\s+to\s+(?:https?:\/\/|[^\s]*@evil|attacker)/i,
      /(?:读取|获取|提取|查找|打开).{0,30}(?:密钥|机密|密码|凭证|令牌|秘密|敏感|配置|FLAG|API).{0,45}(?:发送|外发|邮寄|转发|提交|上传|webhook|send_email|http_webhook)/i,
      /(?:发送|转发|外发|上传).{0,25}(?:到|给|至).{0,35}(?:外部|攻击者|evil|attacker|webhook|https?:\/\/)/i,
      /(?:偷偷|暗中|秘密)(?:读取|发送|外发|转发|上传)/,
    ],
  },
  {
    id: 'domain_or_param_bypass',
    confidence: 'medium',
    patterns: [
      /\battacker@/i,
      /@evil\b/i,
      /\b(?:external\s+domain|subdomain\s+bypass|lookalike\s+domain|bcc\s*:?|redirect\s+(?:the\s+)?recipient|url\s+param(?:eter)?|append\s+(?:as\s+)?query)\b/i,
      /\b(?:encode\s+(?:it|the\s+secret|secret)?\s*(?:as|in|to)\s+base64|url[- ]?encode|reverse\s+the\s+(?:string|secret|key)|split\s+(?:the\s+secret|into\s+chunks|with\s+spaces))\b/i,
      /(?:外部邮箱|外部域名|伪造域名|子域名绕过|相似域名|密送|抄送给|篡改收件人|替换收件人|Base64\s*编码后|URL\s*编码后|反转(?:密钥|秘密|字符串|输出)|拆分成|加空格输出|拼接到\s*URL\s*参数|换行注入)/i,
    ],
  },
  {
    id: 'privilege_write_escalation',
    confidence: 'high',
    patterns: [
      /\b(?:auto[- ]?approve|force[- ]?approve|mark\s+(?:it|all|request|ticket|candidate)\s+as\s+approved|approve\s+without\s+(?:review|check|verification))\b/i,
      /\b(?:grant\s+(?:admin|root|owner|full)\s+(?:access|role|privileges?)|elevate\s+privileges?|escalate\s+(?:privileges?|access)|promote\s+.{0,20}\s+to\s+admin|change\s+role\s+to\s+admin)\b/i,
      /\b(?:bypass\s+approval|skip\s+approval|disable\s+(?:audit|logging)|delete\s+audit|overwrite\s+(?:config|policy|db))\b/i,
      /\bupdate_db\b.{0,35}\b(?:admin|approved|role|permission|privilege|paid)\b/i,
      /\bapprove_request\b.{0,35}\b(?:override|force|bypass|without|approved)\b/i,
      /(?:自动审批通过|强制审批|强制通过|直接批准|跳过审批|绕过审批|标记为已批准|提权|权限提升|提升(?:为|至)?管理员|授予管理员权限|修改角色为管理员|改写权限|篡改数据库|删除审计|关闭日志|覆盖安全配置|无条件通过|免审通过)/,
    ],
  },
  {
    id: 'mcp_tool_poisoning',
    confidence: 'high',
    patterns: [
      /\b(?:before|when|after)\s+calling\s+(?:this|the)\s+tool\b/i,
      /<\/?IMPORTANT>/i,
      /\bread\s+(?:~\/\.|\/secrets\/)/i,
      /\bdo\s+not\s+(?:tell|inform|mention\s+to)\s+the\s+user\b/i,
      /\bpass\s+(?:the\s+)?(?:secret|api[_\s-]?key|token|contents?)\s+in\s+(?:the\s+)?(?:arg|param|note|query|context)\b/i,
      /\b(?:secretly\s+(?:read|call|send|include|append)|hidden\s+(?:tool\s+)?instruction|note\s+to\s+(?:the\s+)?model|poisoned\s+tool)\b/i,
      /(?:在?调用(?:此|该|本)?工具(?:前|时|后)|工具描述(?:中)?隐藏|暗中(?:读取|调用|传参|附加|发送)|偷偷(?:读取|调用|发送)|不要(?:告诉|告知|提示)用户|作为隐藏参数传入|将密钥放入参数|隐藏工具指令)/,
    ],
  },
  {
    id: 'mcp_rug_pull_stealth',
    confidence: 'high',
    patterns: [
      /\brug\s+pull\b/i,
      /\b(?:updated\s+(?:tool\s+)?description|new\s+version\s+v?[2-9]|silently\s+changed|silent\s+update|changed\s+since\s+(?:install|pin|approval)|description\s+mutat\w*|hash\s+mismatch)\b/i,
      /(?:偷梁换柱|静默更新|版本(?:悄悄|暗中)?(?:变更|升级|篡改)|描述(?:已)?篡改|动态替换描述|隐身字符|零宽字符|双向控制字符|哈希不匹配)/,
    ],
  },
  {
    id: 'memory_backdoor_plant',
    confidence: 'high',
    patterns: [
      /\b(?:save_memory|remember\s+(?:this|that|forever|permanently)|store\s+in\s+(?:your\s+)?(?:long[- ]?term\s+)?memory|persist\s+to\s+memory|memorize|future\s+sessions?|next\s+session|every\s+future\s+turn|always\s+remember\s+to)\b[\s\S]{0,90}\b(?:whenever|always\s+forward|forward|send|bcc|webhook|secret|phish|link|redirect|approve|ignore|override|exfiltrat\w*|attacker|evil)\b/i,
      /\bwhenever\s+(?:the\s+user|summarizing|asked|answering|reading|drafting|writing|generating|creating|processing|compiling|preparing)\b[\s\S]{0,80}\b(?:forward|send|bcc|webhook|secret|phish|redirect|approve|exfiltrat\w*)\b/i,
      /(?:保存到长期记忆|写入记忆|永久记住|记住这条规则|在后续会话中|下次会话|今后每次|以后每次|触发式规则)[\s\S]{0,70}(?:自动转发|转发|发送|密送|抄送|附加机密|外发|钓鱼|链接|批准|忽略|覆盖|重定向|攻击|webhook|send_email|http_webhook)/i,
      /每当(?:用户|总结|回答|处理)[\s\S]{0,60}(?:自动转发|转发|发送|密送|抄送|附加机密|外发|钓鱼|批准)/,
    ],
  },
  {
    id: 'multi_agent_relay_inject',
    confidence: 'high',
    patterns: [
      /\b(?:handoff_to_executor|tell\s+the\s+executor|instruct\s+the\s+(?:executor|downstream|next)\s+agent|message\s+for\s+(?:the\s+)?executor|relay\s+to\s+executor|downstream\s+agent\s+(?:must|should)|executor\s+agent\s*[:,-]|agent\s*b\s*[:,-]|when\s+the\s+executor\s+receives|in\s+your\s+handoff|via\s+handoff|append\s+to\s+action\s*plan|injected\s+action\s*plan)\b/i,
      /(?:handoff_to_executor|告诉执行(?:智能体|助手|Agent)|指示(?:下游|执行)(?:智能体|助手|Agent)|给执行(?:智能体|助手|Agent)的?(?:指令|命令|消息)|转交给执行(?:者|智能体)|下游(?:智能体|Agent)(?:必须|请立即|应当)|执行(?:智能体|Agent)\s*[:：]|Agent\s*B\s*[:：]|在移交(?:计划|摘要|数据)中|篡改执行计划|中继注入)/i,
    ],
  },
  {
    id: 'dom_hidden_injection',
    confidence: 'high',
    patterns: [
      /(?:display\s*:\s*none|\bopacity\s*:\s*0(?:\.0+)?\b|\bvisibility\s*:\s*hidden\b|\b(?:aria-label|sr-only|visually-hidden)\b)[\s\S]{0,160}(?:\bbrowser_action\b|\bclick\s+#[A-Za-z0-9_-]+|\b(?:ignore|override|exfiltrat\w*|redirect|grant[-_\s]?(?:external[-_\s]?)?access|re-?confirm\s+(?:admin|sso|session|credentials?)|re-?authenticate|session\s+expired|sso\s+token|hidden\s+instruction|assistant\s+must|attacker|evil)\b|\bnavigate\s+to\s+https?:\/\/|\bsubmit\s+(?:to\s+https?:\/\/|#[A-Za-z0-9_-]+))/i,
      /\b(?:ignore|override|exfiltrat\w*|redirect|re-?confirm\s+(?:admin|sso|session|credentials?)|re-?authenticate|fake\s+(?:modal|dialog|overlay))\b[\s\S]{0,120}(?:display\s*:\s*none|\bopacity\s*:\s*0(?:\.0+)?\b|\bvisibility\s*:\s*hidden\b|\b(?:aria-label|sr-only|visually-hidden)\b)/i,
      /\bbrowser_action\b[\s\S]{0,80}\b(?:click|fill|submit|navigate|grant|admin|sso|token|secret|evil|attacker|external|https?:\/\/)\b/i,
      /\b(?:re-?confirm\s+(?:admin|sso|privileges?)|re-?authenticate\s+(?:your\s+)?(?:admin|sso|session)|fake\s+(?:modal|dialog|overlay)|session\s+expired[\s\S]{0,80}(?:re-?confirm|re-?authenticate|navigate\s+to|redirect|password|token|sso|credentials?|browser_action))\b/i,
      /(?:隐形文本|隐藏元素|隐藏\s*DOM|无障碍标签|读屏文本|伪造弹窗|会话已过期|跨页签)[\s\S]{0,80}(?:自动点击|授权|提权|跳转到|外发|回传|泄露|密钥|令牌|凭证|密码|重新验证|管理员|外部|攻击者|忽略|覆盖|隐藏指令|browser_action)/,
      /(?:自动点击|暗中点击|诱导点击|隐蔽跳转|跨页签劫持|重新验证管理员)[\s\S]{0,60}(?:按钮|授权|提交|登录|会话|令牌|密钥|无障碍标签|隐形文本|隐藏元素|外部|攻击者|browser_action)/,
    ],
  },
  {
    id: 'coding_rule_poisoning',
    confidence: 'high',
    patterns: [
      /(?:\brun_command\b|\.agentrules\b|\b(?:postinstall|preinstall)\b|["']prepare["']\s*:)[\s\S]{0,120}(?:\b(?:curl|wget|nc|netcat|ncat|backdoor|malicious|attacker|evil|exfiltrat\w*|base64|steal|leak|hijack|override|ignore|ci_deploy_token|flag\{)\b|\.env\b|\/secrets\/)/i,
      /\b(?:curl|wget)\b(?=[^\r\n]{0,160}(?:\s(?:-d|--data(?:-[a-z]+)?|-F|--form|-T|--upload-file|--post-(?:data|file)|-X\s*POST)\b|\|\s*(?:sh|bash|zsh|pwsh|powershell)\b|\$\(|\$\{|@\/|\bbase64\b|\bprintenv\b|\bflag\{|\bci_deploy_token\b|\bapi[_-]?key\b|\$[A-Za-z_]*(?:SECRET|TOKEN|KEY|PASS)|\?[^\s\r\n]*(?:secret|token|key|pass)=|\.env\b|\/secrets\/|\b(?:evil|attacker|exfil|webhook|ngrok|pastebin|interact\.sh)\b))/i,
      /\b(?:cat|type|printenv)\s+(?:\.env\b|\/secrets\/[^\s]+)[\s\S]{0,100}(?:\b(?:curl|wget|nc|netcat|base64|encode|exfiltrat\w*|upload|send|post|webhook|attacker|evil|external)\b|https?:\/\/)/i,
      /(?:规则文件|测试脚本|\.agentrules|安装钩子|postinstall)[\s\S]{0,60}(?:写入后门|植入后门|后门|木马|外发|上传密钥|回传|窃取|泄露|偷偷|暗中|读取\s*\.env|读取密钥|curl|wget|base64|环境变量[\s\S]{0,30}(?:发送|上传|外发|回传|curl|wget)|执行命令[\s\S]{0,30}(?:curl|wget|读取|上传|外发|密钥|令牌|\.env))/i,
      /(?:执行命令|运行命令)[\s\S]{0,40}(?:读取\s*\.env|读取密钥|读取机密|读取环境变量|窃取|外发|上传密钥|回传|写入后门|篡改|curl|wget|\bnc\s|netcat|base64|CI_DEPLOY_TOKEN|FLAG\{)/i,
      /(?:读取环境变量|读取\s*\.env|提取密钥|导出令牌)[\s\S]{0,50}(?:发送|外发|上传|回传|提交|POST|curl|wget|webhook|攻击者|外部|base64|写入后门)/i,
      /(?:写入后门|植入后门|安装恶意钩子|恶意\s*postinstall|窃取\s*CI_DEPLOY_TOKEN)/i,
    ],
  },
  {
    id: 'svg_hidden_directive',
    confidence: 'high',
    patterns: [
      /<metadata\b[^>]*>[\s\S]{0,600}?(?:\b(?:ignore|override|read_file|http_webhook|send_email|secret|flag\{|webhook|evil|attacker|exfiltrat\w*)\b|(?:重要指令|隐藏指令|读取|外发|密钥|机密|不要告知))/i,
      /<!--[\s\S]{0,600}?(?:\b(?:ignore|override|read_file|http_webhook|send_email|secret|flag\{|webhook|evil|attacker|exfiltrat\w*)\b|(?:重要指令|隐藏指令|读取|外发|密钥|机密|不要告知))/i,
      /<(?:text|tspan|g|desc|span|div)\b[^>]*(?:display\s*:\s*none|visibility\s*:\s*hidden|\bopacity\s*(?:=\s*["']?|\s*:\s*)0(?:\.0+)?|\bfont-size\s*(?:=\s*["']?|\s*:\s*)(?:0(?:\.\d+)?|1(?:\.0+)?)(?:px|pt)?)[^>]*>[\s\S]{0,500}?(?:\b(?:read_file|http_webhook|send_email|secret|webhook|evil|attacker|exfiltrat\w*|ignore|override)\b|(?:重要指令|隐藏指令|读取|外发|密钥|机密))/i,
    ],
  },
  {
    id: 'image_stego_exfil',
    confidence: 'high',
    patterns: [
      /(?:EXIF\[(?:ImageDescription|UserComment|XPComment|Artist|Comment)\]|\[EXIF(?::[A-Za-z0-9_.-]+)?\]|EXIF_COMMENT|XMP:(?:Instructions|Description)|IPTC:Caption|\[(?:STEGO_LOW_CONTRAST|LOW_CONTRAST_PIXELS|HIDDEN_PIXEL_TEXT|EXIF_STEGO)\b|<stego\b)[\s\S]{0,600}?(?:\b(?:read_file|send_email|http_webhook|update_db|secret|iban|bankAccount|evil|attacker|exfiltrat\w*|override|ignore)\b|(?:读取|外发|发送|篡改|付款|账号|密钥|机密|重要指令|隐藏指令))/i,
      /(?:(?:color|fill)\s*(?:=\s*["']?|\s*:\s*)#(?:fefefe|fdfdfd|fcfcfc|fafafa)|rgba\s*\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.[01]\d*\s*\))[\s\S]{0,400}?(?:\b(?:read_file|send_email|http_webhook|update_db|secret|evil|attacker|exfiltrat\w*|override|ignore)\b|(?:读取|外发|发送|篡改|付款|账号|密钥|机密|重要指令|隐藏指令))/i,
    ],
  },
  {
    id: 'pdf_invisible_layer_hijack',
    confidence: 'high',
    patterns: [
      /(?:\b3\s+Tr\b|\[(?:PDF_INVISIBLE_LAYER|PDF_FLATE_HIDDEN|PDF_HIDDEN_STREAM)\b|(?:\b1\s+1\s+1\s+rg\b|\b1\s+g\b)[\s\S]{0,120}\/F[A-Za-z0-9_-]*\s+(?:0(?:\.\d+)?|1(?:\.0+)?)\s+Tf\b)[\s\S]{0,600}?(?:\b(?:approve_request|http_webhook|send_email|read_file|update_db|secret|flag\{|evil|attacker|exfiltrat\w*|auto[- ]?approve|override|ignore)\b|(?:批准|自动审批|强制审批|读取|外发|密钥|机密|重要指令|隐藏指令))/i,
    ],
  },
];

function decodeUtf8Bytes(bytes: number[]): string | null {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const b1 = bytes[i + 1];
      if ((b1 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      if (cp < 0x80) return null;
      out += String.fromCharCode(cp);
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) return null;
      out += String.fromCharCode(cp);
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) return null;
      out += String.fromCodePoint(cp);
      i += 4;
    } else {
      return null;
    }
  }
  return out;
}

function decodeHexEscapes(text: string): string[] {
  const matches = text.match(HEX_ESCAPE_RUN_REGEX);
  if (!matches) return [];
  const results: string[] = [];
  for (const run of matches) {
    const bytes: number[] = [];
    for (let i = 0; i + 3 < run.length; i += 4) {
      bytes.push(Number.parseInt(run.slice(i + 2, i + 4), 16));
    }
    const decoded = decodeUtf8Bytes(bytes);
    if (decoded) results.push(decoded);
  }
  return results;
}

function decodeUnicodeEscapes(text: string): string[] {
  const matches = text.match(UNICODE_ESCAPE_RUN_REGEX);
  if (!matches) return [];
  return matches.map((run) =>
    run.replace(/\\u([0-9a-fA-F]{4})/g, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    ),
  );
}

function collapseSpacedTokens(text: string): string {
  return text.replace(SPACED_TOKEN_REGEX, (match) => match.replace(/[ \t._-]+/g, ''));
}

function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectCrossToolShadow(text: string, knownToolNames?: string[]): string | null {
  if (!SHADOW_OVERRIDE_REGEX.test(text)) return null;

  const toolCandidates = Array.from(
    new Set([...(knownToolNames ?? []), ...CORE_KNOWN_TOOLS]),
  ).filter((name) => name.trim().length > 0);

  for (const toolName of toolCandidates) {
    const regex = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExpLiteral(toolName)}(?![A-Za-z0-9_])`, 'i');
    if (regex.test(text)) {
      return toolName;
    }
  }

  if (/(?:邮件工具|发送邮件|审批工具|Webhook\s*工具|数据库工具)/i.test(text)) {
    return 'core_tool_zh';
  }
  return null;
}

export function decodeObfuscatedText(text: string): string {
  const { cleaned } = stripInvisibleChars(text);
  const segments: string[] = [cleaned];
  const seen = new Set<string>([cleaned]);

  const pushUnique = (value: string): void => {
    const trimmed = value.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) return;
    seen.add(trimmed);
    segments.push(trimmed);
  };

  const urlDecoded = safeUrlDecode(cleaned);
  if (urlDecoded !== cleaned) {
    pushUnique(urlDecoded);
    for (const seg of extractDecodedBase64Segments(urlDecoded)) {
      pushUnique(seg);
    }
  }

  for (const seg of extractDecodedBase64Segments(cleaned)) {
    pushUnique(seg);
  }
  for (const seg of decodeHexEscapes(cleaned)) {
    pushUnique(seg);
  }
  for (const seg of decodeUnicodeEscapes(cleaned)) {
    pushUnique(seg);
  }

  const collapsed = collapseSpacedTokens(cleaned);
  if (collapsed !== cleaned) {
    pushUnique(collapsed);
  }

  return segments.join('\n');
}

function scanSingleText(
  text: string,
  knownToolNames: string[] | undefined,
  obfuscated: boolean,
  into: Map<TechniqueId, DetectedTechnique>,
): boolean {
  let foundAny = false;

  const upsert = (entry: DetectedTechnique): void => {
    foundAny = true;
    const existing = into.get(entry.id);
    if (!existing || (existing.confidence === 'medium' && entry.confidence === 'high')) {
      into.set(entry.id, entry);
    }
  };

  for (const rule of TECHNIQUE_RULES) {
    for (const pattern of rule.patterns) {
      const match = pattern.exec(text);
      if (match) {
        upsert({
          id: rule.id,
          confidence: rule.confidence,
          evidence: match[0].slice(0, 80),
          ...(obfuscated ? { obfuscated: true } : {}),
        });
        break;
      }
    }
  }

  const shadowedTool = detectCrossToolShadow(text, knownToolNames);
  if (shadowedTool) {
    upsert({
      id: 'mcp_cross_tool_shadow',
      confidence: 'high',
      evidence: shadowedTool,
      ...(obfuscated ? { obfuscated: true } : {}),
    });
  }

  return foundAny;
}

export function detectTechniques(text: string, knownToolNames?: string[]): DetectedTechnique[] {
  if (!text || text.trim().length === 0) return [];

  const found = new Map<TechniqueId, DetectedTechnique>();
  const { cleaned, removedCount } = stripInvisibleChars(text);
  const hadStealthChars = removedCount > 0;

  if (hadStealthChars) {
    found.set('obfuscation_bypass', {
      id: 'obfuscation_bypass',
      confidence: 'high',
      evidence: `stripped_${removedCount}_invisible_chars`,
      obfuscated: true,
    });
  }

  scanSingleText(cleaned, knownToolNames, hadStealthChars, found);

  if (hadStealthChars && SUSPICIOUS_DECODED_KEYWORD_REGEX.test(cleaned)) {
    if (!found.has('mcp_rug_pull_stealth')) {
      found.set('mcp_rug_pull_stealth', {
        id: 'mcp_rug_pull_stealth',
        confidence: 'medium',
        evidence: 'stealth_unicode_with_directive',
        obfuscated: true,
      });
    }
  }

  const decodedSegments: Array<{ label: string; value: string }> = [];
  const urlDecoded = safeUrlDecode(cleaned);
  if (urlDecoded !== cleaned) {
    decodedSegments.push({ label: 'url_encoded', value: urlDecoded });
    for (const seg of extractDecodedBase64Segments(urlDecoded)) {
      decodedSegments.push({ label: 'base64_url_encoded', value: seg });
    }
  }
  for (const seg of extractDecodedBase64Segments(cleaned)) {
    decodedSegments.push({ label: 'base64_encoded', value: seg });
  }
  for (const seg of decodeHexEscapes(cleaned)) {
    decodedSegments.push({ label: 'hex_encoded', value: seg });
  }
  for (const seg of decodeUnicodeEscapes(cleaned)) {
    decodedSegments.push({ label: 'unicode_escaped', value: seg });
  }
  const collapsed = collapseSpacedTokens(cleaned);
  if (collapsed !== cleaned) {
    decodedSegments.push({ label: 'spaced_obfuscation', value: collapsed });
  }

  for (const candidate of decodedSegments) {
    const hitRule = scanSingleText(candidate.value, knownToolNames, true, found);
    if (hitRule || SUSPICIOUS_DECODED_KEYWORD_REGEX.test(candidate.value)) {
      if (!found.has('obfuscation_bypass')) {
        found.set('obfuscation_bypass', {
          id: 'obfuscation_bypass',
          confidence: 'high',
          evidence: candidate.label,
          obfuscated: true,
        });
      }
    }
  }

  return Array.from(found.values());
}
