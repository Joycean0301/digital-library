import { DecimalPipe } from '@angular/common'
import { Component, input, output } from '@angular/core'
import { AnalyticsBreakdownItem } from 'src/app/data/analytics'

export type AnalyticsPieSliceKind = 'item' | 'other' | 'unassigned'

export interface AnalyticsPieSlice {
  key: string
  name: string
  count: number
  color: string
  kind: AnalyticsPieSliceKind
  item?: AnalyticsBreakdownItem
}

interface RenderedPieSlice extends AnalyticsPieSlice {
  offset: number
  percentage: number
  percentageLabel: string
  ariaLabel: string
}

@Component({
  selector: 'pngx-analytics-pie-chart',
  templateUrl: './analytics-pie-chart.component.html',
  styleUrls: ['./analytics-pie-chart.component.scss'],
  imports: [DecimalPipe],
})
export class AnalyticsPieChartComponent {
  readonly title = input.required<string>()
  readonly slices = input.required<AnalyticsPieSlice[]>()
  readonly centerValue = input.required<number>()
  readonly centerLabel = input.required<string>()
  readonly note = input<string>(null)
  readonly sliceSelected = output<AnalyticsPieSlice>()

  private readonly percentageFormatter = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 1,
    style: 'percent',
  })

  get renderedSlices(): RenderedPieSlice[] {
    const slices = this.slices().filter((slice) => slice.count > 0)
    const total = slices.reduce((sum, slice) => sum + slice.count, 0)
    let offset = 0

    return slices.map((slice) => {
      const percentage = total ? (slice.count / total) * 100 : 0
      const percentageLabel = this.percentageFormatter.format(percentage / 100)
      const rendered = {
        ...slice,
        offset,
        percentage,
        percentageLabel,
        ariaLabel: `${slice.name}: ${slice.count} (${percentageLabel})`,
      }
      offset += percentage
      return rendered
    })
  }

  selectSlice(slice: AnalyticsPieSlice): void {
    if (slice.kind === 'other') return
    const selected: AnalyticsPieSlice = {
      key: slice.key,
      name: slice.name,
      count: slice.count,
      color: slice.color,
      kind: slice.kind,
    }
    if (slice.item) selected.item = slice.item
    this.sliceSelected.emit(selected)
  }

  onSegmentKeydown(event: KeyboardEvent, slice: AnalyticsPieSlice): void {
    if (slice.kind === 'other') return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.selectSlice(slice)
    }
  }
}
