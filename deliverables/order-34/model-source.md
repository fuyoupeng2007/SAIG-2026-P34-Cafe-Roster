# 同桌咖啡 · 本机语言模型

第 34 题使用项目已安装的 [Qwen2.5-1.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/tree/91cad51170dc346986eccefdc2dd33a9da36ead9)，Q4_K_M 量化，沿用项目的 shop30 目录名。本机通过 node-llama-cpp 在 CPU 上推理，无需 API 密钥。空闲约三分钟释放模型。

- 文件名为 `qwen2.5-1.5b-instruct-q4_k_m.gguf`，共 1,117,320,736 字节。
- SHA-256 为 `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e`。
- 小禾与小简共用模型，助手切换不改变员工、班表和音色。模型选择排班工具、在可行方案中推荐班次，或生成对话。调班需由使用者核对并确认。仅用于虚拟伙伴排班演示。