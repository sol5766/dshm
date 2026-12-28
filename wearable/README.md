# DSHM 手表遥控

手表与主机使用同一应用身份和签名。手表只显示全屏圆形二维码和 8 位配对码。首次邀请有效期为两分钟。

1. 打开手表端，在主机的「设备控制 → 手表遥控」或「新增主机 → 手表遥控」中扫码。Web 界面也可在「设备与连接 → 远程主机 → 添加远端主机 → 手表配对」或「DS Harness Remote 远程工作台 → 手表配对」中打开。电脑使用前置相机。
2. 首次在主机核对数字并允许遥控。扫码建立的长期凭据由设备安全存储保管。已配对主机在应用运行时尝试自动连接，没有固定授权时限。可在主机解除配对，或在手表「我的设备」中点设备右侧的「···」解除配对。
3. 在手表项目列表向右滑至设备菜单，选择「切换设备」。点「添加设备」让另一台主机扫码，最多保存 8 台。只有当前主机接收对话操作。聊天页点按或下拉顶部标题可以选择模型和思考强度，沿用主机会话模型接口。
4. 左右滑动切换项目文件夹。长按列表进入排序，长按文件夹后左右拖动，点击完成。顺序按工作区 ID 保存在表端，不改主机。新会话使用当前项目的 workspaceId。未分组页使用主机默认位置。
5. 点底部回复按钮输入。配置语音后长按录音，左滑取消，松开转文字，右滑松开发送。单段最多八秒。当前每组展示最近 20 个非空会话，聊天展示最近 12 条文字消息，每条上限 4000 字符。

## 服务和权限

优先尝试华为 Wear Engine 的已绑定设备消息能力，依赖华为服务对应用签名和权限的校验。扫码也支持局域网直连。手表使用网络权限在私有 WLAN 地址监听 TCP 39665 至 39672，配对后用系统 mDNS 发现地址，连接时验证密钥，使用 AES-GCM 加密应用消息。手表不调用公网 API。仅输入数字时，若 Wear Engine 不可用则尝试系统分布式数据对象，依赖系统互信，该备用路径仅在当前会话内生效。

主机通过本机回环接口和启动令牌访问 DSHM。会话走 workspaceRegistry 和 sessionController。推理使用用户在主机配置的模型。语音转写可选，由用户在「手表遥控 → 语音输入」选择阿里云百炼北京地域（千问 3.1 ASR Flash）或 DeepSeek ASR，填写对应的 API Key。自定义服务需要填写兼容 OpenAI 音频转写接口的 HTTPS 完整地址、模型名和密钥。配置由主机 SecretStore 保存，API 密钥不下发到手表。语音由主机提交给用户选择的服务。

## 构建

在 wearable 目录复制 build-profile.template.json5 为 build-profile.json5，配置本机签名后运行 devecocli build --modules wearable。主项目按根目录说明重新打包核心插件和 Host 脚本。手表包不包含 Node 或模型。仓库根目录用 node --experimental-strip-types tools/check-watch.mjs 运行针对性测试。

界面基于本地 HMOS-Remote wearable 工程中的 WatchSessionPage、WatchAgentPage、WatchReplyBar、WatchDraftField、WatchVoiceHalo、WatchMessageRow、WatchMarkdown、WatchPairCode 等实现适配。未引入 Remote 网关、账户或云端凭据。
