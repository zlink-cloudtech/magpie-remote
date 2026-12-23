# Magpie Remote

通过本机 Magpie 网关，使用 SSH 将模型配置部署到远端 Codex 或 VS Code。Web 界面只绑定 `127.0.0.1`。

## 快速开始

1. 复制 `config.local.example.json` 为 `config.local.json`。
2. 填写本机 Magpie 地址和 SSH config 中的目标别名。远端必须能访问 Magpie 网关。
3. 确保 Windows OpenSSH Client 可用，`ssh <alias>` 支持免交互登录。
4. 运行 `npm start` 并打开 `http://127.0.0.1:7421`。
5. 选择 Agent 和模型，测试网关，然后部署。

`config.local.json`、环境变量、LAN key 和个人 SSH 主机信息不会提交到仓库。完整说明见 [README.zh.md](README.zh.md)。
