import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import { provideHttpClientTesting } from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { FormsModule, ReactiveFormsModule } from '@angular/forms'
import { By } from '@angular/platform-browser'
import {
  NgbDropdownModule,
  NgbModal,
  NgbModalModule,
  NgbModalRef,
} from '@ng-bootstrap/ng-bootstrap'
import { NgSelectModule } from '@ng-select/ng-select'
import { NgxBootstrapIconsModule, allIcons } from 'ngx-bootstrap-icons'
import { of, throwError } from 'rxjs'
import { CustomField, CustomFieldDataType } from 'src/app/data/custom-field'
import { PermissionsService } from 'src/app/services/permissions.service'
import { CustomFieldsService } from 'src/app/services/rest/custom-fields.service'
import { SettingsService } from 'src/app/services/settings.service'
import { ToastService } from 'src/app/services/toast.service'
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component'
import { CustomFieldEditDialogComponent } from '../edit-dialog/custom-field-edit-dialog/custom-field-edit-dialog.component'
import { SelectComponent } from '../input/select/select.component'
import { CustomFieldsDropdownComponent } from './custom-fields-dropdown.component'

const fields: CustomField[] = [
  {
    id: 0,
    name: 'Field 1',
    data_type: CustomFieldDataType.Integer,
  },
  {
    id: 1,
    name: 'Field 2',
    data_type: CustomFieldDataType.String,
  },
]

describe('CustomFieldsDropdownComponent', () => {
  let component: CustomFieldsDropdownComponent
  let fixture: ComponentFixture<CustomFieldsDropdownComponent>
  let customFieldService: CustomFieldsService
  let toastService: ToastService
  let modalService: NgbModal
  let settingsService: SettingsService

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        NgSelectModule,
        FormsModule,
        ReactiveFormsModule,
        NgbModalModule,
        NgbDropdownModule,
        NgxBootstrapIconsModule.pick(allIcons),
        CustomFieldsDropdownComponent,
        SelectComponent,
      ],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
    customFieldService = TestBed.inject(CustomFieldsService)
    toastService = TestBed.inject(ToastService)
    modalService = TestBed.inject(NgbModal)
    jest.spyOn(customFieldService, 'listAll').mockReturnValue(
      of({
        all: fields.map((f) => f.id),
        count: fields.length,
        results: fields.concat([]),
      })
    )
    settingsService = TestBed.inject(SettingsService)
    settingsService.currentUser.set({ id: 1, username: 'test' })
    fixture = TestBed.createComponent(CustomFieldsDropdownComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  it('should support add field', () => {
    let addedField
    component.added.subscribe((f) => (addedField = f))
    component.documentId = 11
    component.addField({ field: fields[0].id } as any)
    expect(addedField).not.toBeUndefined()
  })

  it('should support filtering fields', () => {
    const input = fixture.debugElement.query(By.css('input'))
    input.nativeElement.value = 'Field 1'
    input.triggerEventHandler('input', { target: input.nativeElement })
    fixture.detectChanges()
    expect(component.filteredFields.length).toEqual(1)
    expect(component.filteredFields[0].name).toEqual('Field 1')
  })

  it('should support update unused fields', () => {
    component.existingFields = [{ field: fields[0].id } as any]
    component['updateUnusedFields']()
    expect(component['unusedFields']().length).toEqual(1)
    expect(component['unusedFields']()[0].name).toEqual('Field 2')
  })

  it('should list fields already on the document as disabled', () => {
    component.existingFields = [{ field: fields[0].id } as any]
    fixture.detectChanges()
    expect(component.listedFields.map((f) => f.id)).toEqual([0, 1])
    expect(component.isFieldUsed(fields[0])).toBeTruthy()
    expect(component.isFieldUsed(fields[1])).toBeFalsy()
    const fieldButtons = fixture.debugElement.queryAll(By.css('.add-field'))
    expect(fieldButtons[0].nativeElement.disabled).toBeTruthy()
    expect(fieldButtons[1].nativeElement.disabled).toBeFalsy()
  })

  it('should only show delete buttons with delete permission', () => {
    expect(fixture.debugElement.queryAll(By.css('.delete-field'))).toHaveLength(
      0
    )
    jest
      .spyOn(TestBed.inject(PermissionsService), 'currentUserCan')
      .mockReturnValue(true)
    fixture.detectChanges()
    expect(fixture.debugElement.queryAll(By.css('.delete-field'))).toHaveLength(
      fields.length
    )
  })

  it('should delete a field from all documents after confirmation', () => {
    let modal: NgbModalRef
    modalService.activeInstances.subscribe((m) => (modal = m[m.length - 1]))
    const deleteSpy = jest
      .spyOn(customFieldService, 'delete')
      .mockReturnValue(of(true))
    const toastInfoSpy = jest.spyOn(toastService, 'showInfo')
    const listAllSpy = jest.spyOn(customFieldService, 'listAll')
    listAllSpy.mockClear()
    let deletedField: CustomField
    component.deleted.subscribe((f) => (deletedField = f))

    component.deleteField(fields[1])
    expect(modal.componentInstance).toBeInstanceOf(ConfirmDialogComponent)
    expect(deleteSpy).not.toHaveBeenCalled()

    modal.componentInstance.confirmClicked.emit()
    expect(deleteSpy).toHaveBeenCalledWith(fields[1])
    expect(toastInfoSpy).toHaveBeenCalled()
    expect(listAllSpy).toHaveBeenCalled()
    expect(deletedField).toEqual(fields[1])
  })

  it('should show an error if deleting a field fails', () => {
    let modal: NgbModalRef
    modalService.activeInstances.subscribe((m) => (modal = m[m.length - 1]))
    jest
      .spyOn(customFieldService, 'delete')
      .mockReturnValue(throwError(() => new Error('failed')))
    const toastErrorSpy = jest.spyOn(toastService, 'showError')
    let deletedField: CustomField
    component.deleted.subscribe((f) => (deletedField = f))

    component.deleteField(fields[1])
    modal.componentInstance.confirmClicked.emit()
    expect(toastErrorSpy).toHaveBeenCalled()
    expect(modal.componentInstance.buttonsEnabled).toBeTruthy()
    expect(deletedField).toBeUndefined()
  })

  it('should only allow renaming with change permission', () => {
    fixture.debugElement
      .queryAll(By.css('.field-name'))[0]
      .triggerEventHandler('dblclick')
    fixture.detectChanges()
    expect(component.renamingFieldId).toBeNull()
    expect(fixture.debugElement.query(By.css('.rename-field'))).toBeNull()

    jest
      .spyOn(TestBed.inject(PermissionsService), 'currentUserCan')
      .mockReturnValue(true)
    fixture.debugElement
      .queryAll(By.css('.field-name'))[0]
      .triggerEventHandler('dblclick')
    fixture.detectChanges()
    expect(component.renamingFieldId).toEqual(fields[0].id)
    expect(component.renameText).toEqual(fields[0].name)
    expect(fixture.debugElement.query(By.css('.rename-field'))).not.toBeNull()
  })

  it('should rename a field, sending only the new name', () => {
    jest
      .spyOn(TestBed.inject(PermissionsService), 'currentUserCan')
      .mockReturnValue(true)
    const patchSpy = jest
      .spyOn(customFieldService, 'patch')
      .mockReturnValue(of({ ...fields[1], name: 'Renamed' }))
    const toastInfoSpy = jest.spyOn(toastService, 'showInfo')
    let renamedField: CustomField
    component.renamed.subscribe((f) => (renamedField = f))

    component.startRename(fields[1])
    component.renameText = '  Renamed  '
    component.saveRename(fields[1])
    // the blur that follows enter must not save again
    component.saveRename(fields[1])

    expect(patchSpy).toHaveBeenCalledTimes(1)
    expect(patchSpy).toHaveBeenCalledWith({ id: fields[1].id, name: 'Renamed' })
    expect(toastInfoSpy).toHaveBeenCalled()
    expect(renamedField.name).toEqual('Renamed')
    expect(component.renamingFieldId).toBeNull()
  })

  it('should not save an empty or unchanged name, and support cancel', () => {
    jest
      .spyOn(TestBed.inject(PermissionsService), 'currentUserCan')
      .mockReturnValue(true)
    const patchSpy = jest.spyOn(customFieldService, 'patch')

    component.startRename(fields[0])
    component.renameText = '   '
    component.saveRename(fields[0])

    component.startRename(fields[0])
    component.renameText = fields[0].name
    component.saveRename(fields[0])

    component.startRename(fields[0])
    component.renameText = 'Something'
    component.cancelRename()
    component.saveRename(fields[0])

    expect(patchSpy).not.toHaveBeenCalled()
    expect(component.renamingFieldId).toBeNull()
  })

  it('should show an error if renaming a field fails', () => {
    jest
      .spyOn(TestBed.inject(PermissionsService), 'currentUserCan')
      .mockReturnValue(true)
    jest
      .spyOn(customFieldService, 'patch')
      .mockReturnValue(throwError(() => new Error('failed')))
    const toastErrorSpy = jest.spyOn(toastService, 'showError')
    let renamedField: CustomField
    component.renamed.subscribe((f) => (renamedField = f))

    component.startRename(fields[0])
    component.renameText = 'Other'
    component.saveRename(fields[0])

    expect(toastErrorSpy).toHaveBeenCalled()
    expect(renamedField).toBeUndefined()
  })

  it('should cancel renaming when the dropdown closes', () => {
    jest
      .spyOn(TestBed.inject(PermissionsService), 'currentUserCan')
      .mockReturnValue(true)
    component.startRename(fields[0])
    component.onOpenClose(false)
    expect(component.renamingFieldId).toBeNull()
  })

  it('should support getting data type label', () => {
    expect(component.getDataTypeLabel(CustomFieldDataType.Integer)).toEqual(
      'Integer'
    )
  })

  it('should support creating field, show error if necessary, then add', () => {
    jest.useFakeTimers()
    let modal: NgbModalRef
    modalService.activeInstances.subscribe((m) => (modal = m[m.length - 1]))
    const toastErrorSpy = jest.spyOn(toastService, 'showError')
    const toastInfoSpy = jest.spyOn(toastService, 'showInfo')
    const getFieldsSpy = jest.spyOn(
      CustomFieldsDropdownComponent.prototype as any,
      'getFields'
    )
    const addFieldSpy = jest.spyOn(component, 'addField')

    const createButton = fixture.debugElement.queryAll(By.css('button'))[3]
    createButton.triggerEventHandler('click')

    expect(modal).not.toBeUndefined()
    const editDialog = modal.componentInstance as CustomFieldEditDialogComponent

    // fail first
    editDialog.failed.emit({ error: 'error creating field' })
    expect(toastErrorSpy).toHaveBeenCalled()
    expect(getFieldsSpy).not.toHaveBeenCalled()

    // succeed
    editDialog.succeeded.emit(fields[0])
    jest.advanceTimersByTime(100)
    expect(toastInfoSpy).toHaveBeenCalled()
    expect(getFieldsSpy).toHaveBeenCalled()
    expect(addFieldSpy).toHaveBeenCalled()
    jest.useRealTimers()
  })

  it('should support creating field with name', () => {
    let modal: NgbModalRef
    modalService.activeInstances.subscribe((m) => (modal = m[m.length - 1]))
    component.createField('Foo bar')

    expect(modal).not.toBeUndefined()
    const editDialog = modal.componentInstance as CustomFieldEditDialogComponent
    expect(editDialog.object.name).toEqual('Foo bar')
  })

  it('should support arrow keyboard navigation', () => {
    jest.useFakeTimers()
    fixture.nativeElement
      .querySelector('button')
      .dispatchEvent(new MouseEvent('click')) // open
    fixture.detectChanges()
    jest.advanceTimersByTime(100)
    const filterInputEl: HTMLInputElement =
      component.listFilterTextInput.nativeElement
    expect(document.activeElement).toEqual(filterInputEl)
    const itemButtons = Array.from(
      (fixture.nativeElement as HTMLDivElement).querySelectorAll(
        '.custom-fields-dropdown button.add-field'
      )
    )
    filterInputEl.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    )
    expect(document.activeElement).toEqual(itemButtons[0])
    itemButtons[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    )
    expect(document.activeElement).toEqual(itemButtons[1])
    itemButtons[1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })
    )
    expect(document.activeElement).toEqual(itemButtons[0])
    itemButtons[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })
    )
    expect(document.activeElement).toEqual(filterInputEl)
    filterInputEl.value = 'foo'
    component.filterText = 'foo'

    // dont move focus if we're traversing the field
    filterInputEl.selectionStart = 1
    expect(document.activeElement).toEqual(filterInputEl)

    // now we're at end, so move focus
    filterInputEl.selectionStart = 3
    filterInputEl.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    )
    expect(document.activeElement).toEqual(itemButtons[0])
    jest.useRealTimers()
  })

  it('should support arrow keyboard navigation after tab keyboard navigation', () => {
    jest.useFakeTimers()
    fixture.nativeElement
      .querySelector('button')
      .dispatchEvent(new MouseEvent('click')) // open
    fixture.detectChanges()
    jest.advanceTimersByTime(100)
    const filterInputEl: HTMLInputElement =
      component.listFilterTextInput.nativeElement
    expect(document.activeElement).toEqual(filterInputEl)
    const itemButtons = Array.from(
      (fixture.nativeElement as HTMLDivElement).querySelectorAll(
        '.custom-fields-dropdown button.add-field'
      )
    )
    filterInputEl.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })
    )
    itemButtons[0]['focus']() // normally handled by browser
    itemButtons[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })
    )
    itemButtons[1]['focus']() // normally handled by browser
    itemButtons[1].dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
      })
    )
    itemButtons[0]['focus']() // normally handled by browser
    itemButtons[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    )
    expect(document.activeElement).toEqual(itemButtons[1])
    jest.useRealTimers()
  })

  it('should support enter keyboard navigation', () => {
    jest.spyOn(component, 'canCreateFields', 'get').mockReturnValue(true)
    const addFieldSpy = jest.spyOn(component, 'addField')
    const createFieldSpy = jest.spyOn(component, 'createField')
    component.filterText = 'Field 1'
    component.listFilterEnter()
    expect(addFieldSpy).toHaveBeenCalled()

    component.filterText = 'Field 3'
    component.listFilterEnter()
    expect(createFieldSpy).toHaveBeenCalledWith('Field 3')

    addFieldSpy.mockClear()
    createFieldSpy.mockClear()

    component.filterText = undefined
    component.listFilterEnter()
    expect(createFieldSpy).not.toHaveBeenCalled()
    expect(addFieldSpy).not.toHaveBeenCalled()
  })
})
