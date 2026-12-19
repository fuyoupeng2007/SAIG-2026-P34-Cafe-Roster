# 第 34 题 · 同桌咖啡远程上岗排班

使用 Node.js 24。在项目根目录运行 npm install、npm run build、npm start。访问 http://127.0.0.1:18334/s/34 。自动测试使用 npm test。

工作台使用虚拟伙伴和模拟结算数据，可体验申报班次、争班与补班、培训、打卡和结算。只读接口 /api/sample-roster 在每次请求时计算示例排班结果，不读取浏览器里的个人班表。

公开版包含前后端与测试源码，不包含本机模型权重及语音合成可执行程序。完整的离线语音、朗读及语言模型功能需另行配置 dist/models/para30、dist/models/mandarin34 和 dist/models/shop30。语言模型说明见 deliverables/order-34/model-source.md。基础排班和结算可直接用页面控件体验。
