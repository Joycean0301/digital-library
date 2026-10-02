import { ComponentFixture, TestBed } from '@angular/core/testing'
import {
  AnalyticsPieChartComponent,
  AnalyticsPieSlice,
} from './analytics-pie-chart.component'

describe('AnalyticsPieChartComponent', () => {
  let component: AnalyticsPieChartComponent
  let fixture: ComponentFixture<AnalyticsPieChartComponent>

  const slices: AnalyticsPieSlice[] = [
    {
      key: 'item-1',
      name: 'Invoice',
      count: 6,
      color: '#0d6efd',
      kind: 'item',
      item: { id: 1, name: 'Invoice', count: 6 },
    },
    {
      key: 'other',
      name: 'Other',
      count: 3,
      color: '#6c757d',
      kind: 'other',
    },
    {
      key: 'unassigned',
      name: 'No document type',
      count: 1,
      color: '#adb5bd',
      kind: 'unassigned',
    },
  ]

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AnalyticsPieChartComponent],
    }).compileComponents()

    fixture = TestBed.createComponent(AnalyticsPieChartComponent)
    component = fixture.componentInstance
    fixture.componentRef.setInput('title', 'Document Types')
    fixture.componentRef.setInput('slices', slices)
    fixture.componentRef.setInput('centerValue', 2)
    fixture.componentRef.setInput('centerLabel', 'Types')
    fixture.detectChanges()
  })

  it('should render segments, counts and percentages', () => {
    expect(fixture.nativeElement.querySelectorAll('.pie-segment')).toHaveLength(
      3
    )
    expect(fixture.nativeElement.textContent).toContain('Invoice')
    expect(fixture.nativeElement.textContent).toContain('60%')
    expect(fixture.nativeElement.textContent).toContain('Other')
    expect(fixture.nativeElement.textContent).toContain('No document type')
  })

  it('should emit interactive slices from the legend', () => {
    const selected = jest.fn()
    component.sliceSelected.subscribe(selected)

    fixture.nativeElement.querySelector('.pie-legend-button').click()

    expect(selected).toHaveBeenCalledWith(slices[0])
  })

  it('should keep the Other slice non-interactive', () => {
    const selected = jest.fn()
    component.sliceSelected.subscribe(selected)
    const otherSegment =
      fixture.nativeElement.querySelectorAll('.pie-segment')[1]

    expect(otherSegment.getAttribute('tabindex')).toBeNull()
    otherSegment.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(selected).not.toHaveBeenCalled()
  })

  it('should support keyboard selection on interactive segments', () => {
    const selected = jest.fn()
    component.sliceSelected.subscribe(selected)
    const firstSegment = fixture.nativeElement.querySelector('.pie-segment')

    firstSegment.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )

    expect(selected).toHaveBeenCalledWith(slices[0])
  })
})
