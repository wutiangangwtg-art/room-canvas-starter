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
  G --> N[当前机位、模型与材质]
  N --> L
  L --> M[精渲 PNG]
```

## 模块边界

| 模块 | 职责 |
| --- | --- |
| `server.mjs` | 选定单一数据源，读取已声明的文件，提供页面、依赖、只读项目接口及可选渲染入口 |
| `src/validate.js` | 校验数据结构、尺寸、引用、文件名和路径顶点，拒绝未知字段 |
| `src/main.js` | 管理视角、房间、工具、昼夜、A/B 方案、键盘与本地下载 |
| `src/start.js`、`scripts/init-room.mjs` | 浏览器试建与命令行建档，前者使用临时房间和浏览器本地方案，后者独占创建个人项目 |
| `src/library.js`、`src/catalog.js` | 独立的通用材质表、适用表面、搜索、项目合并与导出 |
| `src/pattern.js`、`textures/` | 本机生成的示意纹理与固定清单中的十张公共贴图 |
| `src/plan.js` | 从房间坐标绘制 SVG、尺寸和可操作的房名 |
| `src/openings.js` | 对齐平面与三维的门窗位置，连接敞开的空间 |
| `src/fixtures.js`、`src/bath.js` | 按房间尺寸放置厨卫、玄关和阳台设施 |
| `src/scene.js` | 构造墙体与地面，驱动投影、相机、照明、线路和快照 |
| `src/progressive.js` | 按硬件和连续帧耗时分配像素预算，叠加静止采样 |
| `src/furnish.js` | 根据用途生成可缩放的家具组合，木饰面来自所属房间 |
| `src/lounge.js`、`src/accents.js` | 织物沙发、茶几、灯具与植物，随房间可用范围缩放 |
| `src/interior.js`、`src/window.js` | 实景示意陈设、侧窗、纱帘和程序化远景，独立于平面几何与走线记录 |
| `src/lighting.js` | 按主窗位置估算侧光和明暗衰减，静止后加强接触阴影 |
| `src/optics.js` | 卫浴镜面和金属反射，缺少浮点颜色缓冲支持时使用普通材质 |
| `src/surfaces.js` | 管理材质缓存、程序化纹理、本地图像和换色过渡 |
| `src/walk.js`、`src/cabinet.js` | 对齐可通行开口、分步移动、太阳位置估算、柜体部件和开合状态 |
| `src/controls.js`、`src/workspace.js` | 样板导入、部件联动、日照、项目隔离和本地方案 |
| `src/records.js` | 在原始线路之上补录点位与附件，联查设备，计算矩形铺贴，导入导出档案 |
| `src/studio.js`、`src/photos.js` | 取景、成对出图、同机位对比、停稳任务取消和本机记录恢复 |
| `src/frame.js`、`scripts/frame.mjs` | 导出并校验当前镜头、可见空间、网格、材质和贴图 |
| `studio/frame.py` | 按相机投影重建室内场景与照明，优先使用可用的 GPU，失败后尝试 CPU |
| `scripts/studio.mjs` | 检查请求与本机渲染器，管理后台进程、临时文件与 PNG 输出 |
| `studio/render.py` | 固定构图、材质、照明、相机及 Cycles 出图 |
| `studio/kitchen.py`、`studio/vanity.py`、`studio/lounge.py` | 厨房、盥洗台、客厅三套独立场景 |
| `index.html`、`src/style.css` | 视角栏、操作栏、工具面板、移动设备布局及减少动态效果 |

`GET /api/project` 返回 `{ source, project }`。`source` 为 `example` 或 `private`。只有当前清单中引用的文件可通过 `GET /assets/<文件名>` 加载。服务不写入项目、不列目录、不提供源码文件夹的任意路径。

## 场景状态

`createScene(host, project, { onRoom, onError })` 返回 `update`、`pause`、`snapshot`、`frameSource`、`dispose`。首帧先调用 `update`，随后传入变化的状态。房间和线路均用稳定 ID，空值表示全屋或没有线路选择。

```js
scene.update({
  mode: 'real',
  room: null,
  lighting: 'day',
  quality: 'auto',
  finishes: Object.fromEntries(project.rooms.map(r => [r.id, r.finishes])),
  route: null,
  reduced: false
})
```

用户进入房间时，镜头从全屋正交视角过渡到透视视角。平面单独用 SVG 绘制。选中线路后回到全屋灰模。试配方案共用相机，独立保存每个房间的材质选择。图片异步加载完成后核对当前选项，避免迟到的结果覆盖后一次选择。

实景室内支持 `auto`、`eco`、`standard`、`high`。移动时降低像素预算，静止后按档位累积 3、7 或 13 次采样。新操作清空旧采样，平面视图暂停三维绘制。

## 本机状态

A/B、施工档案和出图各用独立的 IndexedDB 存储。数据源与项目内容共同决定项目键。原始文件发生变化前，先分开导出方案、档案和图片。项目接口不接收这些改动。

## 本机精渲

`GET /api/studio` 查询[本机渲染](STUDIO.md#精渲当前机位)是否启用。开发环境可指定带 `bpy` 的 `ROOM_CANVAS_PYTHON`，优先于 `BLENDER_BIN`。两者均须指向可信程序。渲染任务仅接受同源请求，要求 `X-Room-Render: 1`。

- `POST /api/frame` 接收室内透视或全屋正交相机，校验宽高比和投影类型。`snapshot()` 后调用 `frameSource()` 固定相机，用户选择精渲时才执行返回的导出函数。贴图长边不超过 1024 像素，JSON 上限 48 MiB。
- `POST /api/studio` 渲染固定样板。JSON 上限 1024 字节，只接受下列五个字符串字段。

| 字段 | 取值 |
| --- | --- |
| `scene` | `kitchen`、`vanity`、`lounge` |
| `light` | `day`、`night` |
| `wall`、`wood`、`floor` | 六位十六进制颜色 |

每个服务只运行一个任务。断开请求或超时 5 分钟后终止，进程退出时清理临时目录。PNG 输出移除注释和渲染标记。

## 扩展接口

- **异形空间**　为[数据协议](DATA.md)补充多边形轮廓，同步更新平面、三维拾取和相机边界。
- **定制家具**　以房间局部坐标和米制单位载入模型，分开记录变换矩阵与材质槽。
- **设备和管线**　用独立 ID 关联端点、控制关系和图纸。查看器只读，不下发控制指令。
