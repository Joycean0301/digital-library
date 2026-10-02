import { ComponentFixture, TestBed } from '@angular/core/testing'
import { NgxBootstrapIconsModule, allIcons } from 'ngx-bootstrap-icons'
import { DocumentApprovalStatus } from 'src/app/data/document'
import { ApprovalBadgeComponent } from './approval-badge.component'

describe('ApprovalBadgeComponent', () => {
  let fixture: ComponentFixture<ApprovalBadgeComponent>
  let component: ApprovalBadgeComponent

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ApprovalBadgeComponent,
        NgxBootstrapIconsModule.pick(allIcons),
      ],
    }).compileComponents()
    fixture = TestBed.createComponent(ApprovalBadgeComponent)
    component = fixture.componentInstance
  })

  it('renders a pending badge', () => {
    component.status = DocumentApprovalStatus.Pending
    fixture.detectChanges()
    const text = fixture.nativeElement.textContent
    expect(text).toContain('Chờ duyệt')
  })

  it('renders a rejected badge', () => {
    component.status = DocumentApprovalStatus.Rejected
    fixture.detectChanges()
    expect(fixture.nativeElement.textContent).toContain('Bị từ chối')
  })

  it('renders nothing for approved', () => {
    component.status = DocumentApprovalStatus.Approved
    fixture.detectChanges()
    expect(fixture.nativeElement.textContent.trim()).toBe('')
  })
})
