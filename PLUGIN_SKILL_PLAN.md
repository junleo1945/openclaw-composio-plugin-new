# Composio Plugin 二开与 Skill 安装方案

## 目标

当前插件已经能在 OpenClaw 启动时连接 Composio MCP、获取工具并注册到代理中。

下一阶段目标不是直接改成由 skill 替代 plugin，而是拆成两层：

- `skill` 负责引导用户安装和配置
- `plugin` 负责运行时连接、拉取工具、注册工具、执行工具

这样可以把“安装流程”和“运行时逻辑”分开，后续维护成本更低，用户体验也更顺。

## 解耦原则

这个插件不能和未来的 skill 强绑定。

必须始终满足下面两点：

- plugin 可以被单独安装、单独配置、单独运行
- skill 只是可选的安装向导，不是前置依赖

也就是说：

- 不使用 skill，用户也应该能正常安装和使用 plugin
- 使用 skill 时，只是把安装和配置流程自动化

工程上应始终保持：

- `plugin` 是能力主体
- `skill` 是辅助入口

## 当前实现概况

当前仓库的主流程大致如下：

1. `index.ts` 在插件注册时读取配置
2. 创建共享 MCP client
3. 用同步 `curl` 请求 `tools/list`
4. 拿到工具列表后一次性注册所有工具
5. 工具真正执行时，再通过 MCP SDK 的 `callTool` 调用远端工具

当前结构可以工作，但存在几个问题：

- 工具发现和工具执行走了两套不同实现
- 启动阶段强依赖同步拉取远端工具列表
- 缓存只覆盖工具数组，没有状态管理
- CLI `doctor` 复制了一套工具拉取逻辑
- 后续如果要接入 skill，安装期和运行期职责边界不够清晰

## 二开核心方向

最优先的改造，不是先改交互，而是先把运行时流程统一。

### 核心原则

- 安装逻辑放到 `skill`
- 运行逻辑放到 `plugin`
- 工具发现和工具执行统一走同一个 runtime
- 配置写入支持 CLI 和 skill 复用
- 插件在“未完成配置”时要优雅降级

## 推荐架构

建议把项目拆成这几个职责模块：

- `src/runtime.ts`
  - 管理 MCP client 连接
  - 拉取工具列表
  - 缓存工具目录
  - 执行工具调用
  - 提供健康状态

- `src/registry.ts`
  - 接收 `Tool[]`
  - 负责向 OpenClaw 注册工具
  - 处理重复注册和增量注册

- `src/cache.ts`
  - 内存缓存和磁盘缓存
  - 缓存 TTL
  - 缓存来源标记

- `src/openclaw-config.ts`
  - 读写 `~/.openclaw/openclaw.json`
  - 设置 plugin enabled
  - 设置 `consumerKey`
  - 设置 `mcpUrl`
  - 确保 `tools.alsoAllow` 包含 `composio`

- `src/cli.ts`
  - 只保留 CLI 命令入口
  - 内部调用 `openclaw-config.ts` 和 `runtime.ts`

## 推荐运行时流程

改造后的 plugin 启动流程建议如下：

1. 读取配置
2. 初始化 `ComposioRuntime`
3. 优先从内存缓存或磁盘缓存拿工具目录
4. 先注册缓存中的工具，保证启动速度
5. 后台刷新远端最新工具列表
6. 如果发现新增工具，则补注册
7. 工具执行统一通过 runtime 调用 `callTool`

### 不建议继续保留的设计

- 不建议继续用 `curl` 单独请求 `tools/list`
- 不建议让 `doctor` 保持独立实现
- 不建议把配置写入逻辑继续散落在 CLI 中

## 推荐运行时接口

建议 runtime 暴露的接口如下：

```ts
type ComposioRuntime = {
  ensureConnected(): Promise<void>;
  listTools(opts?: { forceRefresh?: boolean }): Promise<Tool[]>;
  refreshTools(): Promise<Tool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
  getStatus(): {
    connected: boolean;
    toolCount: number;
    source?: "memory" | "disk" | "remote";
    lastError?: string;
    fetchedAt?: number;
  };
};
```

这样后面这些入口都能共用：

- 插件启动时注册工具
- CLI `doctor`
- skill 安装后的验证
- 未来的工具刷新能力

## 推荐缓存策略

推荐采用“缓存优先 + 后台刷新”的方式。

### 流程

1. 启动先读磁盘缓存
2. 如果有缓存，先注册缓存工具
3. 后台异步刷新远端工具列表
4. 刷新成功则更新缓存，并补注册新增工具
5. 刷新失败则保留已有缓存工具可用

### 好处

- 启动更快
- 远端偶发波动不会直接导致插件不可用
- 用户通过 skill 安装后，即使首次刷新失败，也更容易排查

## Skill 的职责

skill 不应该承担 MCP 工具执行，只做安装向导和环境准备。

### skill 负责的事情

- 检查 OpenClaw 是否可用
- 检查 plugin 是否已安装
- 如果没安装，则安装 plugin
- 检查 `consumerKey` 是否已配置
- 引导用户提供 `consumerKey`
- 写入或增量更新 `~/.openclaw/openclaw.json`
- 确保 `tools.alsoAllow` 包含 `composio`
- 提示或执行 `openclaw gateway restart`
- 做一次安装后的验证

### plugin 负责的事情

- 读取配置
- 连接 Composio MCP
- 获取工具目录
- 注册工具
- 执行工具
- 缓存与刷新
- 错误提示与降级

## Skill 推荐交互流程

用户触发 skill 后，建议按以下顺序执行：

1. 检查 OpenClaw 环境是否存在
2. 检查 Composio plugin 是否已安装
3. 若未安装，执行安装
4. 检查配置文件中是否已有 `plugins.entries.composio`
5. 检查是否已有 `consumerKey`
6. 若无 key，引导用户提供
7. 写入配置
8. 确保 `tools.alsoAllow` 含 `composio`
9. 提示或执行 `openclaw gateway restart`
10. 运行 `openclaw composio doctor` 或 runtime 自检
11. 告诉用户插件已经可用

## Skill 状态机建议

为了让 skill 可重复运行，建议把引导过程抽象成 4 种状态：

- `未安装插件`
- `已安装但未配置 key`
- `已配置但未生效`
- `已完成可用`

这样 skill 再次运行时，可以继续推进，而不是重复做无意义操作。

## 推荐的 Skill 目录结构

如果后面要单独做一个安装 skill，建议结构类似：

```text
skills/
  install-composio-plugin/
    SKILL.md
    scripts/
      check-env.sh
      install-plugin.sh
      update-config.js
      verify.sh
    templates/
      config-example.json
```

## SKILL.md 应写清楚的规则

建议 skill 文档中明确以下规则：

- 先检查再安装，不要直接覆盖
- 优先复用已有配置
- 配置修改必须是增量 merge，不允许整文件覆盖
- 如果缺 `consumerKey`，必须向用户索取，不能伪造
- 修改完成后提醒重启 gateway
- 最后必须做一次验证

## 对当前插件的改造建议

为了让 skill 更容易接入，这个插件本身建议先做两步结构调整。

### 第一阶段

- 抽出 `src/openclaw-config.ts`
- 把 `src/cli.ts` 中的配置读写逻辑迁移过去
- 让 CLI 和未来 skill 共用同一套配置操作

### 第二阶段

- 新增 `src/runtime.ts`
- 把当前工具发现、连接、执行逻辑统一到 runtime
- 让 `index.ts`、`doctor`、未来 skill 验证都调用 runtime

## 推荐的最小可行版本

如果先做 MVP，不要一次做太多。第一版只需要做到：

1. skill 检查 plugin 是否安装
2. skill 写入 Composio 配置
3. skill 提醒用户重启 gateway
4. skill 运行一次 `doctor`

这版已经足够支撑“通过 skill 引导用户安装插件”。

## 后续增强方向

在 MVP 跑通后，可以再考虑下面这些增强点：

- 工具过滤能力
  - `includeTools`
  - `excludeTools`
  - `includePrefixes`

- 动态刷新工具目录
- 增量注册工具
- 对失效工具做下线提示
- 统一的健康状态查询接口
- 将部分全量工具注册模式升级为“搜索 + 执行”的代理模式

## 结论

这个项目后续最合理的产品形态是：

- `skill` 是安装助手
- `plugin` 是能力载体

而工程上最优先的事情是：

1. 抽离公共配置模块
2. 抽离统一 runtime

这样你后面不管是通过 skill 安装、通过 CLI 安装，还是做自动验证，都会更稳，也更容易维护。
