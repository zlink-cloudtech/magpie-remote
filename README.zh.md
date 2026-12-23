# Magpie Remote

在运行 Magpie 的本机用 Web 页面把 Magpie 模型部署到 SSH 远端的 Codex CLI 或 VS Code Remote SSH。

## 快速开始

1. 复制 `config.local.example.json` 为 `config.local.json`。
2. 设置 `gatewayUrl` 为远端主机可访问的 Magpie 地址，并设置 `sshTarget` 为本机 SSH config 别名。
3. 确保 Windows OpenSSH Client 可用，且 SSH 目标允许 BatchMode 登录。
4. 在本目录运行 `npm start`，打开 `http://127.0.0.1:7421`。
5. 选择目标 Agent、模型，测试网关并部署。

## 本地设置

`config.local.json` 和 LAN key 不提交到仓库。也可以通过以下环境变量覆盖本地设置：

| 变量 | 用途 |
| --- | --- |
| `MAGPIE_REMOTE_PORT` | Web 监听端口，默认 7421 |
| `MAGPIE_CODEX_CATALOG` | 本机 Magpie Codex 模型目录 |
| `MAGPIE_GATEWAY_URL` | 远端可访问的 Magpie `/v1` 地址 |
| `MAGPIE_SSH_TARGET` | SSH config Host 别名 |
| `MAGPIE_LAN_KEY_FILE` | Magpie LAN key JSON 文件 |
| `MAGPIE_LAN_KEY` | 显式设置 LAN key |

## Agent 支持

### Codex

部署会完整替换远端 `~/.codex/config.toml`，先为原文件创建时间戳备份；会生成所选模型的 `~/.codex/magpie-model-catalog.json`。其他 Codex 配置（如 MCP/TUI）会被替换。远端文件权限设为 `600`。部署后重启 Codex，模型可从 `/model` 切换。

### VS Code Remote SSH

VS Code Chat 通过 Magpie Custom Endpoint 使用 `/v1/chat/completions`。远端 Remote SSH 用户设置写入 `~/.vscode-server/data/Machine/settings.json`，模型目录位于同目录的 `chatLanguageModels.json`。设置只更新 `chat.defaultModel`，模型组保留其他 provider 项。远端文件包含 Magpie bearer key，权限设为 `600`。

该方式适用于 VS Code Remote SSH host-specific settings。模型列表在 VS Code 1.122 及更新版本的 Copilot Chat 中使用。需要时在 VS Code 运行 Developer: Reload Window。

## 安全

- 页面只监听 `127.0.0.1`。不要把服务暴露给不可信网络。
- LAN key 只在本机服务内读取，不发送到浏览器；部署期间通过 SSH/SCP 写入远端文件。
- 连接测试只请求 `/v1/models`，不发起推理请求。
- 本机临时部署文件在操作完成后删除。