# 数据协议 v1

## 建立项目

在项目根目录执行，示例尺寸请替换为实际值，单位为米。

```sh
npm run init-room -- --width 4.2 --depth 3.5 --height 2.7 --name 会客区
npm run check
npm start
```

命令只创建单间，不覆盖已有项目。用 `--kind` 选择家具，默认 `lounge`。多房间可参考[示例数据](../example/project.json)。

横厅三居参考[福州万科金域滨江 100 ㎡ 户型](https://m.fang.com/xiaoqu/fz/hxreport/2212187400/210360085/0)的空间关系。原资料标注套内 78.59 ㎡。示例将书房用作第三间房，简化了墙体和凹角，尺寸、门窗、家具与线路均为示意。

服务优先读取 `private/project.json`。没有该文件时使用示例，`npm run example` 可直接打开示例。

```text
private/
  project.json
  assets/
    grain.jpg
    section.pdf
  notes.md
```

`assets` 在没有引用图片或图纸时可以省略。`notes.md` 是可选的本地记录，应用不会读取。文件名和字段都区分大小写，JSON 使用 UTF-8。

## 最小可运行项目

手动建档时，将以下内容保存为 `private/project.json`。

```json
{
  "version": 1,
  "title": "单间练习",
  "rooms": [
    {
      "id": "space",
      "name": "试验间",
      "kind": "empty",
      "x": 0, "z": 0,
      "width": 4, "depth": 3, "height": 2.7,
      "finishes": { "floor": "light", "wall": "chalk", "wood": "brown" }
    }
  ],
  "materials": [
    { "id": "light", "name": "浅砂", "surface": "floor", "color": "#dfd6bf", "pattern": "stone" },
    { "id": "chalk", "name": "白垩", "surface": "wall", "color": "#f8f6f1" },
    { "id": "brown", "name": "棕木", "surface": "wood", "color": "#947158", "pattern": "oak" }
  ],
  "routes": []
}
```

## 坐标与字段

全部长度使用米。平面左上角为约定原点，X 轴向右，Z 轴向下，Y 轴从地面向上。坐标允许负值。房间的位置是其左上角，宽度沿 X，进深沿 Z。家具使用房间局部坐标。线路顶点使用全屋坐标。

| 对象 | 必填 | 可选 |
| --- | --- | --- |
| 项目 | `version` 固定为数字 1，`title`、`rooms`、`materials`、`routes` | 无 |
| 房间 | `id`、`name`、`kind`、`x`、`z`、`width`、`depth`、`height`、`finishes` | `drawing`、`openings` |
| 材质 | `id`、`name`、`surface`、`color` | `texture`、`pattern`、`swatch`、`brand`、`code`、`roughness`、`repeat` |
| 线路 | `id`、`name`、`kind`、`room`、`detail`、`points` | 无 |

- 各类 ID 在对应列表内唯一，由英文字母开头，后接英数字、短横线或下划线，最多 48 个字符。避免使用对象原型中的名称。项目标题、显示名称和线路说明分别最多 100、80、300 个字符。未知字段会被拒绝。
- 允许 1 至 128 个互不重叠、可贴边的矩形。平面边界在 ±1000 米内，宽深 0.5 至 100 米，高 1 至 20 米。`kind` 可选 `lounge`、`sleep`、`work`、`dining`、`kitchen`、`bath`、`entry`、`balcony`、`empty`。
- `openings` 最多 32 项，例如 `[{"side":"right","start":0.3,"width":0.9,"kind":"door"}]`。`top`、`bottom` 从左量，`left`、`right` 从上量。门 `door`、窗 `window` 和敞口 `passage` 不可重叠。共墙两面分别填写，敞口对齐后可看见相邻空间。
- 允许 3 至 256 个材质。`finishes` 需要完整的 `floor`、`wall`、`wood` 三个引用，引用的材质 `surface` 必须一致。`color` 为六位十六进制颜色，`pattern` 可用 `oak`、`stone`、`plain`、`veneer`、`travertine`、`marble`、`terrazzo`、`ribbed`、`kitkat`、`slab`、`mosaic` 和[内置贴图](MATERIALS.md)中的 `scan-*` 标识。指定 `texture` 时优先显示本地图片。
- 允许 0 至 512 条线路。`kind` 可选 `water`、`power`、`light`、`network`。`room` 为所属房间 ID。`points` 含 2 至 256 个 `[x,y,z]` 顶点，相邻点不得重复。每个顶点都要位于某个房间内或边界上，至少一个在所属房间。检查顶点不代表两点间一定连通。
- `texture` 和 `drawing` 只写 `assets` 内的单个文件名。主文件名用 1 至 96 个英数字、短横线或下划线，以英数字开头，避开系统保留名。支持 PNG、JPG、JPEG、WebP，图纸也支持 PDF。不使用远程 URL、子目录或符号链接。单个素材最大 32 MiB，项目 JSON 最大 4 MiB。

## 部件与样板

- 房间的 `finishes` 可以按部件覆盖选材。可用键为 `desk` 桌面、`drawer` 抽屉柜、`back` 背板、`base` 地柜、`upper` 吊柜、`counter` 台面、`fabric` 织物。可跨分类引用材质，实际部件取决于房间和门窗。删除覆盖项恢复联动。
- `brand` 和 `code` 各限 48 字。粗糙度 `roughness` 为 0.05 至 1。`repeat` 填横纵两个重复系数，范围 0.1 至 10。600 × 1200 mm 的纹理可填 `[1.6667, 0.8333]`。异形家具按模型 UV 展开。
- 「添加样板」会把照片缩成 JPEG 存入 `swatch`，含数据前缀最多 320000 字符，不能与 `texture` 并用。导出方案包含用到的新增样板。超过项目容量时，改用外部 `assets` 文件。
- 以上均为可选扩展，旧版 v1 数据可直接打开。浏览器补录的单点、附件、施工记录和铺贴用[档案备份](RECORDS.md#备份)保存，与 `routes` 分开。

## 从图纸开始

- 毫米除以 1000 换算成米。若图纸纵轴向上，反转纵向坐标。先用 `empty` 核对尺寸。
- 房间关联图纸用 `"drawing": "section.pdf"`，材质指定纹理用 `"texture": "grain.jpg"`。文件均放在 `private/assets/`。
- 缺少走线记录时保留 `"routes": []`。数据修改后运行 `npm run check`，通过后重启服务并刷新。

## 内置材质与个人资料

查看器自动合并 `src/library.js` 的公共材质。不同表面可共用同一花色，各自使用独立 ID。导出保留原项目材质，只追加当前方案用到的公共材质和自建样板。超过 256 款时先备份，再清理未引用的条目。

保留查看器的 `textures/` 目录。个人资料仅放入 `private/`，恢复方案见[保存与恢复](START.md#保存与恢复)。
