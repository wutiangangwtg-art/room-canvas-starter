[![Room Canvas 3D+ · 把户型图变成能走进去的家。横厅三居全屋实景模型](docs/cover-v2.0.0.jpg)](docs/cover-v2.0.0.jpg)

# Room Canvas · 空间画布

[**v2.0.0 · 3D+**](CHANGELOG.md)　[新手指南](docs/START.md)　[材质库](docs/MATERIALS.md)　[取景与精渲](docs/STUDIO.md)　[施工档案](docs/RECORDS.md)

白天喜欢的那块木头，晚上开了灯，还喜欢吗？

[![同一间客厅，同一套搭配，左边是白天，右边是夜晚。两图均由公开示例在本机精渲](docs/light-v2.0.0.jpg)](docs/light-v2.0.0.jpg)

## 从一张户型图开始

把仓库链接和这句话发给 Codex，附上遮住个人信息的户型图或 CAD 截图。

> 请按 AGENTS.md 帮我在本机搭好空间画布。先做一个房间，每次只问一项缺少的资料。没有图纸就打开示例。不要公开我的资料。

图纸由支持看图的助手解读。手边只有净宽、进深和层高，也可以直接点「用我的户型」。

## 在示例里试一圈

| 想看什么 | 去哪里试 |
| --- | --- |
| 从客厅走到阳台 | 进入 3D 实景，拖动环视，用 WASD 或「漫游」摇杆移动 |
| 书桌换木色，吊柜留白 | 在方案 B 里点「换材」，单选桌面。打开「取景 → 对比」，拖动分界线 |
| 阳台柜里能放下什么 | 打开「门柜」，试开折叠门，输入物品尺寸，查看柜口余量 |
| 冬天的阳光能照到哪儿 | 点太阳，设定纬度和北向，选冬至，拖动时间 |
| 墙里哪儿有管线 | 打开「水电」，按空开或机柜端口查已记录的点位和走线 |

## 本机运行

准备 Node.js 22+ 和支持 WebGL 2 的浏览器。在项目目录运行

```sh
npm ci --ignore-scripts
npm run check
npm start
```

打开 [本机查看器](http://127.0.0.1:4178/)。画质默认自动调节。上方两组图均由公开示例精渲，安装 Blender 4.5 后用 `npm run studio` 启动即可出图。日常看房、换材和实时对比无需 Blender。

[接入个人项目](docs/DATA.md) · [开发架构](docs/ARCHITECTURE.md) · [从旧版升级](CHANGELOG.md#从旧版升级)

## 项目关注度

![Star 与 Fork 总数、每日新增 Star](docs/stars.svg)

## 支持作者

<p align="center">
  <a href="docs/wechat-tip.png"><img src="docs/wechat-tip.png" alt="微信赞赏码" width="240"></a>
</p>
