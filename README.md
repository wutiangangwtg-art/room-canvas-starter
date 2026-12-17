# Room Canvas · 空间画布

用自己的户型预览装修搭配，在同一机位比较墙漆、地板和柜门的昼夜效果。

[![厨房精细样板，暖白上柜、木纹下柜与深色墙砖](docs/cover-v1.1.0.jpg)](docs/guide-v1.1.0.jpg)

[操作长图](docs/guide-v1.1.0.jpg) · [新手指南](docs/START.md) · [71 款材质](docs/MATERIALS.md) · [精细样板](docs/STUDIO.md) · [更新记录](CHANGELOG.md)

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

**试一次换色**　会客区 → 方案 B → 换材 → 墙面 → 搜索 `HC-114`。选中鼠尾草绿，切回 A 对比原色。

刷新会重置试配。保留两套搭配时，请分别导出 A、B 并改名。

[接入个人项目](docs/DATA.md) · [开发架构](docs/ARCHITECTURE.md) · [从旧版升级](CHANGELOG.md#从旧版升级)

## 项目关注度

![Star 与 Fork 总数、每日新增 Star](docs/stars.svg)

## 支持作者

<p align="center">
  <a href="docs/wechat-tip.png"><img src="docs/wechat-tip.png" alt="微信赞赏码" width="240"></a>
</p>
