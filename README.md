<picture>
  <source media="(prefers-color-scheme: dark)" srcset="showcase/header-dark.png">
  <img src="showcase/header-light.png" alt="I slept better (a small line chart, 7.8) once I stopped working late, trained more often (a small bar chart, 4), and rent took half my spending (a small split bar, 49%).">
</picture>

# Inline Charts

Show the numbers behind a sentence, inside the sentence. Inline Charts adds small bar, line and pie charts to your [Obsidian](https://obsidian.md) notes.

"I slept better once I stopped working late" is only a feeling, until the chart next to it shows 5.1 hours a night in week 1 and 7.8 in week 4. That is what this plugin is for: monthly reviews, project updates, study logs, any note where you make a claim and have the numbers.

## Install

1. Download **[inline-charts.zip](inline-charts.zip?raw=true)** and copy it.
2. In Obsidian, open **Settings → Community plugins**. If they are off, turn them on there.
3. Click the folder icon next to **Installed plugins**.
4. Paste the zip in the folder that opens.
5. Right-click the zip, choose **Extract All**, then **Extract**. On a Mac, double-click it instead.
6. Back in Obsidian, click the reload icon, then turn on **Inline Charts**.

![On Windows: downloading the zip, opening Community plugins in Obsidian's settings, clicking the folder icon, pasting the zip in the plugins folder, extracting it with Extract All, then clicking reload and turning on Inline Charts.](showcase/install.gif)

## Type a chart by hand

A chart is a short piece of inline code, so your notes stay readable without the plugin.

| Type this | In a sentence | On its own line |
| --- | --- | --- |
| `` `bar: Jan 3, Feb 5, Mar 8` `` | Small bars and the last value | A row for each value |
| `` `line: Jan 3, Feb 5, Mar 8` `` | A small line and the last value | A line chart with its lowest, highest and latest value |
| `` `pie: Rent 35, Stock 40, Wages 25` `` | A small split bar and the first share | A bar split into shares, with a list |

Names are optional: `` `bar: 3 5 8` `` works too.

## Good to know

- Bars and lines always include 0, so sizes can be compared fairly.
- A pie shows up to eight shares. With more, the last ones are added up as "Other".
- Colours come from your theme's accent colour, in light and dark mode.
- Obsidian turns its Insert menu off inside table cells. Use the command palette there.
- Select **Done** before you switch to another note, or the rows you typed are lost.
- It works offline, collects nothing and sends nothing.

## License

[MIT](LICENSE)
