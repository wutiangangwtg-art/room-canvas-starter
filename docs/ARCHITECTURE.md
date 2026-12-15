# 查看器架构

```mermaid
flowchart LR
  A[虚构示例] --> C[本机查看服务]
  B[个人数据与素材] --> C
  C --> D[校验字段和引用]
  D --> E[页面状态]
  E --> F[SVG 平面]
  E --> G[Three.js 三维场景]
  E --> H[本地方案导出]
  G --> I[浏览器快照]
  E --> J[内置样板 JPG]
  E --> K[样板类型、昼夜、三色]
  K --> L[可选的本机 Cycles 渲染]
  L --> M[样板 PNG]
```

## 模块边界

| 模块 | 职责 |
| --- | --- |
| `server.mjs` | 选定单一数据源，读取已声明的文件，提供页面、依赖、只读项目接口及可选渲染入口 |
| `src/validate.js` | 校验数据结构、尺寸、引用、文件名和路径顶点，拒绝未知字段 |
| `src/main.js` | 管理视角、房间、工具、昼夜、A/B 方案、键盘与本地下载 |
| `src/start.js`、`scripts/init-room.mjs` | 浏览器试建与命令行建档，前者只保存在内存中，后者独占创建个人项目 |
| `src/library.js`、`src/catalog.js` | 独立的通用材质表、适用表面、搜索、项目合并与导出 |
| `src/pattern.js`、`textures/` | 本机生成的示意纹理与固定清单中的十张公共贴图 |
| `src/plan.js` | 从房间坐标绘制 SVG、尺寸和可操作的房名 |
| `src/scene.js` | 构造墙体与地面，驱动投影、相机、照明、线路和快照 |
| `src/furnish.js` | 根据用途生成可缩放的家具组合，木饰面来自所属房间 |
| `src/lounge.js`、`src/accents.js` | 织物沙发、茶几、灯具与植物，随房间可用范围缩放 |
| `src/interior.js`、`src/window.js` | 实景示意陈设、侧窗、纱帘和程序化远景，独立于平面几何与走线记录 |
| `src/lighting.js` | 侧光、灯带与共享深度纹理，静止后用屏幕空间采样加强接触阴影 |
| `src/surfaces.js` | 管理材质缓存、程序化纹理、本地图像和换色过渡 |
| `src/studio.js` | 管理取景窗口、内置样片与房间配色。缓存两张结果，关闭窗口时释放 |
| `scripts/studio.mjs` | 检查请求与本机渲染器，管理后台进程、临时文件与 PNG 输出 |
| `studio/render.py` | 固定构图、材质、照明、相机及 Cycles 出图 |
| `studio/kitchen.py`、`studio/vanity.py`、`studio/lounge.py` | 厨房、盥洗台、客厅三套独立场景 |
| `index.html`、`src/style.css` | 视角栏、操作栏、工具面板、移动设备布局及减少动态效果 |

`GET /api/project` 返回 `{ source, project }`。`source` 为 `example` 或 `private`。只有当前清单中引用的文件可通过 `GET /assets/<文件名>` 加载。服务不写入项目、不列目录、不提供源码文件夹的任意路径。

## 场景状态

`createScene(host, project, { onRoom, onError })` 返回 `update`、`snapshot`、`dispose`。首帧先调用 `update`，随后传入变化的状态。房间和线路均用稳定 ID，空值表示全屋或没有线路选择。

```js
scene.update({
  mode: 'real',
  room: null,
  lighting: 'day',
  finishes: Object.fromEntries(project.rooms.map(r => [r.id, r.finishes])),
  route: null,
  reduced: false
})
```

用户进入房间时，镜头从全屋正交视角过渡到透视视角。平面单独用 SVG 绘制。选中线路后回到全屋灰模。试配方案共用相机，独立保存每个房间的材质选择。图片异步加载完成后核对当前选项，避免迟到的结果覆盖后一次选择。

## 精细样板

普通服务提供[内置日景 JPG](STUDIO.md)，`GET /api/studio` 返回本机渲染是否可用。使用 `npm run studio` 启动并找到可执行程序后，页面可向 `POST /api/studio` 发起一次渲染。推荐使用本机 Blender 4.5，可通过 `BLENDER_BIN` 指定程序。开发环境若已配置支持 `bpy` 的 Python，可设置 `ROOM_CANVAS_PYTHON`，优先级高于 `BLENDER_BIN`。两者都只应指向可信的本机程序。

请求须来自同源页面，带 `X-Room-Render` 值 `1`，内容为不超过 1024 字节的 JSON。仅接受五个字符串字段，`scene` 取 `kitchen`、`vanity` 或 `lounge`，`light` 取 `day` 或 `night`，`wall`、`wood`、`floor` 均为六位十六进制颜色。浏览器按房间和方案解析色值。请求不含项目、照片、贴图、房间名、尺寸、机位或输出路径。

每个服务只运行一个后台任务。渲染器按固定参数启动，使用独立的临时配置和输出目录。断开请求或超过 5 分钟时终止任务，进程退出后清理临时文件。返回的 PNG 移除注释和渲染标记，用户可自行下载。

## 继续扩展

- 非矩形空间可新增轮廓、开口与墙段协议。同步更新平面、三维建模、拾取和相机边界，再用凹多边形等虚构样本测试。
- 精确家具可将本地模型清单加入协议，用房间局部坐标与米制单位替换程序化家具。对接时把变换矩阵、材质槽和测量依据分开记录。
- 若要为个人户型做离线渲染，应单独设计相机、几何和光照传输流程。保留样板接口的五字段限制。
- 设备或管线图可通过独立 ID 关联端点、控制关系与资料。展示层不负责下发控制指令。
