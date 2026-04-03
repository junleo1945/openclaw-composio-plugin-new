# Composio Plugin Architecture

## 目标

当前插件的结构目标是：

- plugin 可以独立安装和运行
- future skill 只作为可选安装向导
- 安装期逻辑、运行期逻辑、工具注册逻辑彼此解耦

## 当前模块划分

### `index.ts`

插件入口，负责：

- 读取插件配置
- 注册 CLI
- 初始化 runtime
- 启动时加载工具目录
- 注册缓存工具
- 后台刷新并增量补注册
- 维护 prompt 状态

### `src/openclaw-config.ts`

安装期配置模块，负责：

- 读取 `~/.openclaw/openclaw.json`
- 增量更新 `plugins.entries.composio`
- 设置 `consumerKey`
- 设置 `mcpUrl`
- 设置 `enabled`
- 确保 `tools.alsoAllow` 包含 `composio`

这个模块后续可同时被：

- CLI 复用
- skill 复用
- 安装脚本复用

### `src/cli.ts`

CLI 入口模块，负责：

- `setup`
- `status`
- `doctor`

CLI 本身不再直接维护配置读写细节，也不再单独维护一套工具获取链路。
它内部复用：

- `openclaw-config.ts`
- `runtime.ts`

### `src/runtime.ts`

运行时统一入口，负责：

- 建立 MCP client
- 提供工具目录读取接口
- 提供工具目录刷新接口
- 提供工具调用接口
- 提供运行状态查询接口

目标是把“工具发现”和“工具执行”统一到同一套运行时抽象里。

### `src/tools.ts`

工具目录模块，负责：

- 工具目录内存缓存
- 工具目录磁盘缓存
- 工具目录刷新
- 从 MCP 服务端拉取工具清单

这个模块不再负责 OpenClaw tool 注册。

### `src/registry.ts`

工具注册模块，负责：

- 将远端 `Tool[]` 注册成 OpenClaw tools
- 避免重复注册
- 处理工具执行结果格式化

### `src/client.ts`

共享 MCP client 模块，负责：

- 复用 MCP client 连接
- 统一 client 初始化
- 统一连接失败处理

### `src/state.ts`

全局缓存状态模块，负责：

- 工具目录缓存
- MCP client 缓存

使用 `globalThis + Symbol.for()` 保证多次加载插件时缓存可复用。

## 当前启动流程

插件启动时按以下顺序执行：

1. `index.ts` 读取配置
2. 注册 CLI
3. 检查 plugin 是否启用
4. 检查 `consumerKey` 是否存在
5. 创建 `ComposioRuntime`
6. 查看 runtime 当前缓存状态
7. 如果存在缓存工具：
   - 先注册缓存工具
   - 将插件置为 ready
   - 后台刷新远端工具目录
   - 对新增工具做补注册
8. 如果没有缓存工具：
   - 主动拉取工具目录
   - 注册工具
   - 将插件置为 ready

## 当前缓存策略

当前采用：

- 内存缓存优先
- 其次磁盘缓存
- 最后远端刷新

特点：

- 冷启动更快
- 远端偶发失败时更容易降级
- 后续更适合配合 skill 做安装后验证

## 当前解耦原则

必须始终坚持以下约束：

- plugin 不依赖 skill 才能运行
- skill 不直接实现 plugin 的运行时能力
- CLI、skill、脚本都可以复用同一套配置能力
- 启动注册、doctor、后续验证都尽量复用同一套 runtime

## 当前已完成的结构调整

已经完成：

- 配置逻辑从 CLI 抽离到 `openclaw-config.ts`
- 工具发现与执行统一到 `runtime.ts`
- 启动流程改成缓存优先 + 后台刷新
- 注册逻辑从 `tools.ts` 抽离到 `registry.ts`

## 后续建议

下一阶段如果继续优化，优先考虑：

1. 增加工具过滤能力
2. 增强 runtime 状态信息
3. 为 skill 安装流程补验证入口
4. 视情况补一个更明确的目录缓存 TTL 和刷新策略说明
