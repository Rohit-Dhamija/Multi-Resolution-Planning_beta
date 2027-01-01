import { axisFor, template, type Layer } from './horizons.ts'
import { addBar, addRule, parseTex, setToday } from './tex.ts'
import type { GroupColor } from './groupColors.ts'
import type { PlanGroup } from './workspace.ts'

const yellow = '#9c8700'
const violet = 'violet'

// Build a standalone figure, never a Plan. It has no editing or persistence hooks.
export function planExamples(layer: Layer, month: string) {
  const calendar = parseTex(template(layer, month, layer === 'vision' ? 24 : 6, `${month}-01`))
  let chart = parseTex(setToday(calendar, null))
  const groups: PlanGroup[] = []
  function group(name: string, color: GroupColor, bars: [string, number, number][]) {
    const rows: number[] = []
    for (const [label, start, end] of bars) {
      rows.push(chart.rows.length)
      chart = parseTex(addBar(chart, label, start, end))
    }
    groups.push({ id: `example-${groups.length}`, name, color, rows })
  }

  if (layer === 'vision') {
    group('Example Goal (Your Favorite Sport)', yellow, [
      ['Improve technique', 1, 6],
      ['Build endurance', 1, 4],
      ['Prepare for the season', 3, 6],
    ])
    group('Example Goal (Get a Job)', violet, [
      ['Skill development', 1, 6],
      ['Internship', 7, 12],
      ['Job', 13, 24],
    ])
  } else if (layer === 'projects') {
    group('Improve technique', yellow, [
      ['Practise the fundamentals', 1, 2],
      ['Mental Conditioning', 1, 4],
      ['Play practice matches', 2, 5],
    ])
    group('Skill development', violet, [
      ['Choose a target role', 1, 1],
      ['Build a portfolio', 1, 4],
      ['Practise interviews', 5, 6],
    ])
    chart = parseTex(addRule(chart, 'First match', 3, 'black'))
  } else {
    group('Practise the fundamentals', yellow, [
      ['Choose two drills', 1, 3],
      ['Practise twice a week', 4, 24],
      ['Review progress', 25, chart.last],
    ])
    group('Build a portfolio', violet, [
      ['Choose a sample project', 1, 3],
      ['Create a first draft', 4, 21],
      ['Ask for feedback', 22, chart.last],
    ])
  }
  return { chart, axis: axisFor(layer, chart, month), groups }
}
