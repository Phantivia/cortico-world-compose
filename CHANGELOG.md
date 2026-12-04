# Changelog

## 0.5.0

- 乐器表加中文别名：古筝/古琴、二胡、笛子、箫、琵琶、唢呐、扬琴等按最接近的 General MIDI 音色解析；回执按表里的英文名记账。
- `compose_instruments` 新增 `source: "bank"`：读已安装音色库里真实存在的 preset，每行给出可直接写的字段（`gm <program> bank <bank>` 或 `drum kit <program>`），可按 query、program、bank 过滤；不带过滤时给每个 bank 的 preset 数量。
- 声部可以写 `gm <program> bank <bank>`，用 bank 0 以外的变体；渲染时先发 bank select（CC0）再发 program。默认音色库里 17 号 bank 有 66 个变体，8 号 bank 有 29 个。
- 新歌字段 `drumKit`：选鼓组 program，`sheet` 与 `notes` 两种记谱可用；不写时用音色库的第一套鼓。ABC 与 score 文本暂时只能用默认鼓组。
- `compose_read` 无标题时也列出只有谱子、没有音频的草稿，标「not rendered」。
- 渲染接入 `AbortSignal`：停止 World 会中断正在进行的渲染，不再等整首渲完。
- 新增长度上限 15 分钟；超过时在渲染前拒绝并给出时长与原因，不再让整首 Float32 和 WAV 把进程撑大。

## 0.4.1

- 设备播放的 audify 移进独立子进程：主进程不再加载原生音频模块，同一台机器上别的扩展也带 audify 时，两份不会在同一个 Node 进程里相遇（以前会 `AddEnvironmentCleanupHook` 断言失败，exit 134）。
- 选设备、音量、立即停止、面板不开也能播，行为不变；播放自然结束时子进程回报，World 的状态跟着清空。
- 设备下拉改为读 World 启动时刷新的缓存；刷新完成前只有「系统默认设备」。
- 播放子进程在宿主退出或 World 停止时关闭，空闲 30 秒也会退出，不占着声卡。

## 0.4.0

- 128 个 General MIDI program 都有名字、别名和音域；以前只有 50 个，其余只能写 `gm <n>` 盲猜。
- 新增 `compose_instruments`：不带参数列分类和数量，可按分类、名字/别名片段或 program 0–127 过滤；每行给名字、program、MIDI 音域和别名。
- `notes`、`compose_phrase` 的工具说明只保留 8 个常用音色，其余用 `compose_instruments` 按需查，避免每轮请求把整张表塞进上下文；`compose_render`、`score`、`abc` 同样不再列全表。
- 未知乐器的错误不再列全表，只提示用 `compose_instruments` 查或用 `gm 0–127`。
- ABC 的 `%%MIDI program` 超出 0–127 时报错，不再原样交给合成器。
- `distortion guitar` 现在是 GM program 30（Distortion Guitar）；program 29 仍叫 `overdrive guitar`，保留 `rock guitar` 别名。

## 0.3.1

- 「曲子」页签多一个「打开产物库」按钮，在文件管理器里打开 `outputDir`(曲子的 WAV 和谱子、`phrases/` 里的乐句都在里面),方便拿去别处用。

## 0.3.0

- 新增乐句：`compose_phrase` 写下一两句并立刻渲染，存进乐句本(`outputDir` 下的 `phrases/`);`compose_play`、`compose_read`、`compose_open` 对乐句名同样有效;
  曲子里写 `@乐句名` 就把它当动机用，渲染时把那一行抄进曲子自己的 `motifs`。
- World 页多一个「键盘」页签：鼠标或电脑键盘弹，节拍器可开可关，按录音键录一段，停下时作为 `compose.take` 事件发给 Coo,
  带音符数据、(开了节拍器时)对齐到十六分音符的谱面和这段演奏的音频;录的这段也存成乐句。乐句本里的每一条都能在页签里试听，琴键跟着亮。
- 环境提示词开头改成两种尺寸(乐句和整首),说明什么时候一句就够。

## 0.2.0

- 自动伴奏变成可以按段解除的默认值:`band` 逐个角色(和弦、贝斯、鼓、过门)关掉或换乐器;行里可以写力度记号、叠音(`C3+G3`)、分组(`[..]`);
  同一件乐器可以多行(`piano:left`);各段可以有自己的拍号、速度和调，拍号放开到 5/4、6/8、7/8 这类;乐器可以用 GM 音色号，鼓可以用 GM 键号。
  不用这些写法的谱子编配结果与 0.1.0 相同。
- 新增两种记谱方式(配置 `toolset`):`score` 把同一套记法写成一整段文本，`abc` 用 ABC 记谱。
- 回执的段落一行写明这一段乐队实际出了哪几个角色。
- 工具说明里的示例换成不带旋律的格式示意(原来那句示例会被模型原样写进曲子)。
- 面板按各段的拍号和速度画小节线、走播放线。

## 0.1.0

- 第一版:`compose_render`、`compose_revise`、`compose_read`、`compose_play`;11 种律动的自动伴奏;渲染回执带测量结果。
- `compose_play` 在配置里选定的输出设备上播放，`compose_stop` 停止，`compose_open` 用系统播放器打开文件。
- World 页的「曲子」面板：钢琴卷帘、段落与和弦、实测电平、和弦外音标记、浏览器试听与设备播放。
