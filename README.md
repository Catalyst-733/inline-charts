# Inline Charts

Show the numbers behind a sentence, inside the sentence. Inline Charts adds small bar, line and pie charts to your [Obsidian](https://obsidian.md) notes.

![Writing a December update in Obsidian: typing a line chart into a sentence, adding a bar chart from the right-click menu, pointing at a small chart to see it big, typing a chart on its own line, clicking it to turn it into a pie, then switching to a light theme.](showcase/showcase.gif)

"I slept better once I stopped working late" is only a feeling, until the chart next to it shows 5.1 hours a night in week 1 and 7.8 in week 4. That is what this plugin is for: monthly reviews, project updates, study logs, any note where you make a claim and have the numbers.

## Install

1. In Obsidian, open **Settings → Community plugins**. If they are off, turn them on there.
2. Click **Browse** and search for **Inline Charts**.
3. Click **Install**, then **Enable**.

### Or install it from a zip

1. Download **[inline-charts.zip](https://github.com/Catalyst-733/inline-charts/releases/latest/download/inline-charts.zip)** and copy it.
2. In Obsidian, open **Settings → Community plugins**. If they are off, turn them on there.
3. Click the folder icon next to **Installed plugins**, and paste the zip in the folder that opens.
4. Right-click the zip, choose **Extract All**, then **Extract**. On a Mac, double-click it instead.
5. Back in Obsidian, click the reload icon, then turn on **Inline Charts**.

## Type a chart by hand

A chart is a short piece of inline code, so your notes stay readable without the plugin.

| Type this | In a sentence | On its own line |
| --- | --- | --- |
| `` `bar: Jan 3, Feb 5, Mar 8` `` | Small bars and the last value | A row for each value |
| `` `line: Jan 3, Feb 5, Mar 8` `` | A small line and the last value | A line chart with its lowest, highest and latest value |
| `` `pie: Rent 35, Stock 40, Wages 25` `` | A small split bar and the first share | A bar split into shares, with a list |

Names are optional: `` `bar: 3 5 8` `` works too.

### Choose where the axis starts and ends

Bars and lines start at 0. When your numbers are close together, like body weight, every point then looks the same. Click the chart and use the small box at the bottom:

- **Auto** goes from your lowest value to your highest, and follows your numbers when they change.
- **Min** and **Max** set the start and the end yourself. If a value is outside them, the axis stretches to fit it.

The choice is saved in the text, so you can also type it:

| Type this | The axis |
| --- | --- |
| `` `line: Mon 71.4, Tue 71.1, Wed 70.6, min: auto` `` | Goes from 70.6 to 71.4 |
| `` `line: Mon 71.4, Tue 71.1, Wed 70.6, min: 68, max: 75` `` | Goes from 68 to 75 |

## Good to know

- Bars and lines start at 0 unless you choose otherwise, so sizes can be compared fairly.
- `min:` and `max:` do nothing on a pie, and are ignored if they aren't numbers.
- A pie shows up to eight shares. With more, the last ones are added up as "Other".
- Colours come from your theme's accent colour, in light and dark mode.
- Obsidian turns its Insert menu off inside table cells. Use the command palette there.
- Select **Done** before you switch to another note, or the rows you typed are lost.
- It works offline, collects nothing and sends nothing.

## License

[MIT](LICENSE)
