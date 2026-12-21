# Room Canvas · 空间画布

[![等搬进来，咱们多在家吃饭吧。](docs/cover-v1.2.0.jpg)](docs/guide-v1.2.0.jpg)

把自己的户型放进电脑，试试墙漆、地板和柜门。白天在窗边看中的木色，等晚上开了灯，再看一眼。

**[v1.2.0 · 晚饭以后](CHANGELOG.md)**　新示例是一套建面约 100 ㎡ 的横厅三居，11 个空间都能走进去看。转动时优先保持流畅，停稳后逐步细化光影。选好角度，直接[精渲当前机位](docs/STUDIO.md)。

[餐桌选色长图](docs/guide-v1.2.0.jpg) · [新手指南](docs/START.md) · [71 款材质](docs/MATERIALS.md) · [分享海报](docs/poster-v1.2.0.jpg)

## 把仓库链接发给 Codex

> 请按 AGENTS.md 帮我在本机搭好空间画布。先做一个房间，每次只问一项缺少的资料。没有图纸就打开示例。不要公开我的资料。

发图前遮住姓名、地址、电话和二维码。图纸由支持看图的助手解读。

## 本机运行

下载并解压 Releases 中的源码包，准备 Node.js 22+ 和支持 WebGL 2 的浏览器。在项目目录运行以下命令。

```sh
npm ci --ignore-scripts
npm run check
npm start
```

打开 [本机查看器](http://127.0.0.1:4178/)。有尺寸就点「用我的户型」，没有也可以直接进入示例。

**试试长图里的餐桌**　进入餐厅，切到夜晚。在方案 B 里点「换材 → 木饰面」，选可可棕，切回 A 对比浅桦木。

画质默认自动调节。实时预览和截图只需浏览器。要精渲，安装 Blender 4.5 后将启动命令换成 `npm run studio`。

刷新会重置试配。保留两套搭配时，请分别导出 A、B 并改名。

[接入个人项目](docs/DATA.md) · [开发架构](docs/ARCHITECTURE.md) · [从旧版升级](CHANGELOG.md#从旧版升级)

## 项目关注度

![Star 与 Fork 总数、每日新增 Star](docs/stars.svg)

## 支持作者

<p align="center">
  <a href="docs/wechat-tip.png"><img src="docs/wechat-tip.png" alt="微信赞赏码" width="240"></a>
</p>
