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

`GET /api/studio` 查询渲染状态。[启用本机渲染](STUDIO.md#用自己的配色出图)后，`POST /api/studio` 提交任务。开发环境可指定带 `bpy` 的 `ROOM_CANVAS_PYTHON`，优先于 `BLENDER_BIN`。两者均须指向可信程序。

仅接受同源请求，要求 `X-Room-Render: 1`。JSON 上限 1024 字节，只接受五个字符串字段。

| 字段 | 取值 |
| --- | --- |
| `scene` | `kitchen`、`vanity`、`lounge` |
| `light` | `day`、`night` |
| `wall`、`wood`、`floor` | 六位十六进制颜色 |

每个服务只运行一个任务。断开请求或超时 5 分钟后终止，进程退出时清理临时目录。PNG 输出移除注释和渲染标记。

## 扩展接口

- **异形空间**　为[数据协议](DATA.md)补充轮廓、开口和墙段，同步更新平面、三维拾取和相机边界。
- **定制家具**　以房间局部坐标和米制单位载入模型，分开记录变换矩阵与材质槽。
- **整屋离线渲染**　相机、几何和光照需独立传输，保持现有样板接口的五字段限制。
- **设备和管线**　用独立 ID 关联端点、控制关系和图纸。查看器只读，不下发控制指令。
