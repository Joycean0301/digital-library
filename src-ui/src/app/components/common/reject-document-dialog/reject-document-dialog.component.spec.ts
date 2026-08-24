import { ComponentFixture, TestBed } from '@angular/core/testing'
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap'
import { RejectDocumentDialogComponent } from './reject-document-dialog.component'

describe('RejectDocumentDialogComponent', () => {
  let component: RejectDocumentDialogComponent
  let fixture: ComponentFixture<RejectDocumentDialogComponent>

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RejectDocumentDialogComponent],
      providers: [NgbActiveModal],
    }).compileComponents()
    fixture = TestBed.createComponent(RejectDocumentDialogComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  it('should not emit when reason is blank', () => {
    const spy = jest.spyOn(component.confirmed, 'emit')
    component.reason = '   '
    component.confirm()
    expect(spy).not.toHaveBeenCalled()
  })

  it('should emit the trimmed reason on confirm', () => {
    const spy = jest.spyOn(component.confirmed, 'emit')
    component.reason = '  không hợp lệ  '
    component.confirm()
    expect(spy).toHaveBeenCalledWith('không hợp lệ')
  })
})
