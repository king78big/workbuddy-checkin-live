// 两个区域共用账单接口，域名和活动规则由账号区域决定。
const REGIONS = {
  cn: {
    key: "cn",
    name: "国内版",
    api: "https://copilot.tencent.com",
    domain: "copilot.tencent.com",
  },
  intl: {
    key: "intl",
    name: "国际版",
    api: "https://www.workbuddy.ai",
    domain: "www.workbuddy.ai",
    // 国际版除签到外还记录每日活跃状态。
    activeModel: "deepseek-v4.1-flash",
    activePrompt: "你好",
  },
};
const regionOf = (r) => REGIONS[String(r ?? "").trim()] || REGIONS.cn;
export { regionOf };
