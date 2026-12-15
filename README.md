# dsh-image-guard

为 DeepSeek Harness（DSH）保留 PNG、JPEG 原图，并在 OpenAI Responses 和 Chat Completions 请求发出前，将内联 WebP 转成 PNG。

有些网关只接受 PNG 和 JPEG。即使你上传的是 PNG，DSH 也可能在保存附件或生成请求图片时把它转为 WebP。如果网关返回下面的错误，先检查出站请求中的 `image_url`：

> Only Base64 PNG/JPEG images or public HTTPS PNG/JPEG URLs are verified.

如果它以 `data:image/webp;base64,` 开头，这个插件可以处理。它不会下载或改写远程图片链接，也不能修复不可访问的 HTTPS 地址。

## 安装

已在 macOS 桌面版 DSH `0.3.0-rc.2` 上测试插件 `2.1.0`。需要宿主提供 Cordis、pi-ai 和 Sharp。

```sh
git clone https://github.com/1624847010/dsh-image-guard.git
cd dsh-image-guard
pwd
```

复制 `pwd` 输出的绝对路径，在 DSH 中发送以下指令，把路径替换为实际值：

> 请用 plugin_manager 的 install_bundle 安装本地目录 `/absolute/path/dsh-image-guard`，并检查 dsh-image-guard 是否已启用。

如果管理器返回 `restart-required`，请完全退出 DSH 再打开。若安装来源显示 `link:`，请保留该目录，移动它会使链接失效。无需修改应用包或手动编辑 profile。

## 验证

1. 在新会话上传一张带透明通道的 PNG，确认模型能读取它。
2. 发送一张 WebP，检查 Responses 的 `input` 或 Chat Completions 的 `messages`。对应的图片应为 `data:image/png;base64,...`，超出预算时可能是 JPEG。
3. 要验证原图直通，解码出站 PNG 或 JPEG 的 Base64，比较它与原文件的 SHA-256。不要公开包含图片或凭据的完整请求。

## 转换规则与边界

| 场景 | 行为 |
| --- | --- |
| 新上传的 PNG、JPEG | 在共享附件服务中保留原始字节，跳过归一化和请求缩放。此行为影响所有使用该服务的模型，也会保留 EXIF、GPS 等元数据。 |
| 历史 WebP 或其他 Sharp 可解码的内联图片 | 在 pi-ai 的 `openai-responses` 和 `openai-completions` 路由中转为 PNG。动画取首帧，无法恢复之前有损压缩丢失的细节。 |
| 内联图片合计超过 20 MiB | 按完整 Data URL 的字节数计算。优先尝试将较大的新转 PNG 改为白底 JPEG（质量 92），仅采用更小的结果。仍超限则中止请求，请拆分发送。 |
| 文本、工具、模型参数和远程链接 | 保持不变。支持 `image_url` 字符串和 `image_url.url` 两种结构。 |

宿主的上传限制和模型预算仍然有效，图片可能在进入请求回调之前就被拒绝或卸载。20 MiB 不是整个 HTTP 请求体的上限。

## 开发与升级

```sh
npm test              # 原生服务、格式转换和本地 HTTP 测试
npm run test:native   # 只运行 Cordis 集成测试
npm pack --dry-run    # 检查发布内容
```

测试使用本机回环地址及模拟凭据，不请求真实模型。测试服务器收到请求后故意返回 HTTP 400，断言检查的是实际收到的请求体。

桌面版使用 Electron 读取 ASAR。测试启动器优先使用 `DSH_NODE_EXECUTABLE`，否则尝试 macOS 默认安装路径。自定义安装可用 `DSH_IMAGE_GUARD_ROOT` 指向含 `node_modules` 的 DSH 根目录。仅设置路径不能让普通 Node.js 读取 ASAR。

- [index.mjs](./index.mjs) 注册插件并随 Cordis 生命周期恢复服务方法。
- [adapter-v1.mjs](./adapter-v1.mjs) 包装附件服务和 pi-ai 请求快照，串联已有的 `onPayload` 回调。
- [guard.mjs](./guard.mjs) 处理图片格式与总量预算。
- [runtime.mjs](./runtime.mjs) 定位宿主模块与 Sharp。

适配层使用 DSH 内部方法。升级时应检查 `requestVersion`、`requestImageVariantId`、`streamWithSnapshot` 和 `streamSimple`，再运行测试并验证桌面冷启动。清单允许 `^0.3.0-rc.2` 和 `0.2.2-rc.5`，不代表每个版本都已实测。

## 卸载

在 DSH 插件管理器中移除 `dsh-image-guard`（`remove_bundle`），按提示重启。卸载不会重写已保存的历史附件。
