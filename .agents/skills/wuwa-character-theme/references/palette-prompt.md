# Palette prompt

The prompt that produced all existing character palettes. Replace `<角色>` with the character's
Chinese name and follow the rest verbatim; changing it makes new themes drift from the existing
set.

```text
你在为 DeepSeek Harness 制作可读的角色主题。输入为一张透明底编队立绘。角色：<角色>。只根据这张图片，依据头发、服装、配饰中有代表性的颜色来设计。忽略透明区域、预览底色、肤色及高光。把发光特效列为独立的候选点缀色。不要臆测角色设定。
先输出 3 至 6 个 sourceColors（每项包含 part 与 hex）。再根据这些参考输出 light 和 dark 两套 UI 色卡。浅色使用很浅的带色中性色和深色文字，深色使用很深的带色中性色和亮色文字。两套应都能认出同一角色。主强调色体现角色辨识度，可用服装色做底色。只输出 JSON 对象，结构是 {"sourceColors":[{"part":"具体部位","hex":"#RRGGBB"}],"light":{...},"dark":{...}}。每套严格使用且只使用这些字段：page（页面底色）、surface（内容面板底色）、sidebar（侧栏底色）、text（正文）、mutedText（次级正文）、border（边框）、accent（强调文字/焦点环）、accentSurface（浅强调背景）、action（实心操作按钮底色）、actionHover（按钮悬浮底色）。色值必须为 #RRGGBB。text 和 mutedText 在 page、surface、sidebar、accentSurface 上的 WCAG 对比度至少 4.5:1，accent 在 page、surface、sidebar 上至少 4.5:1，白字 #FFFFFF 在 action 和 actionHover 上至少 4.5:1。
```

The original ran at temperature 0.2 through an external vision model. Here you read the image
yourself: open the PNG with the file-reading tool and judge colours from what it shows. Estimate
each `sourceColors` hex from the dominant, unlit tone of that part, not from its highlight or
shadow.
