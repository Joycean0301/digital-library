import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  QueryList,
  ViewChild,
  ViewChildren,
  inject,
  signal,
} from '@angular/core'
import { FormsModule, ReactiveFormsModule } from '@angular/forms'
import { NgbDropdownModule, NgbModal } from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first, takeUntil } from 'rxjs'
import { CustomField, DATA_TYPE_LABELS } from 'src/app/data/custom-field'
import { CustomFieldInstance } from 'src/app/data/custom-field-instance'
import {
  PermissionAction,
  PermissionType,
  PermissionsService,
} from 'src/app/services/permissions.service'
import { CustomFieldsService } from 'src/app/services/rest/custom-fields.service'
import { ToastService } from 'src/app/services/toast.service'
import { pngxPopperOptions } from 'src/app/utils/popper-options'
import { matchesSearchText } from 'src/app/utils/text-search'
import { LoadingComponentWithPermissions } from '../../loading-component/loading.component'
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component'
import { CustomFieldEditDialogComponent } from '../edit-dialog/custom-field-edit-dialog/custom-field-edit-dialog.component'

@Component({
  selector: 'pngx-custom-fields-dropdown',
  templateUrl: './custom-fields-dropdown.component.html',
  styleUrls: ['./custom-fields-dropdown.component.scss'],
  imports: [
    NgbDropdownModule,
    NgxBootstrapIconsModule,
    FormsModule,
    ReactiveFormsModule,
  ],
})
export class CustomFieldsDropdownComponent extends LoadingComponentWithPermissions {
  private customFieldsService = inject(CustomFieldsService)
  private modalService = inject(NgbModal)
  private toastService = inject(ToastService)
  private permissionsService = inject(PermissionsService)

  public popperOptions = pngxPopperOptions

  @Input()
  documentId: number

  @Input()
  disabled: boolean = false

  @Input()
  existingFields: CustomFieldInstance[] = []

  @Output()
  added: EventEmitter<CustomField> = new EventEmitter()

  @Output()
  created: EventEmitter<CustomField> = new EventEmitter()

  /** Emitted after a field was deleted (from every document) */
  @Output()
  deleted: EventEmitter<CustomField> = new EventEmitter()

  /** Emitted after a field was renamed (the name applies to every document) */
  @Output()
  renamed: EventEmitter<CustomField> = new EventEmitter()

  @ViewChild('listFilterTextInput') listFilterTextInput: ElementRef
  @ViewChildren('button') buttons: QueryList<ElementRef>
  @ViewChild('renameInput') renameInput: ElementRef

  /** Id of the field whose name is being edited, if any */
  public renamingFieldId: number = null
  public renameText: string

  public readonly doubleClickToRenameText = $localize`Double-click to rename`

  private customFields: CustomField[] = []
  private readonly unusedFields = signal<CustomField[]>([])
  private keyboardIndex: number

  public get filteredFields(): CustomField[] {
    return this.unusedFields().filter(
      (f) => !this.filterText || matchesSearchText(f.name, this.filterText)
    )
  }

  /** All fields matching the filter, including the ones already on the document */
  public get listedFields(): CustomField[] {
    return this.customFields.filter(
      (f) => !this.filterText || matchesSearchText(f.name, this.filterText)
    )
  }

  public filterText: string

  get canCreateFields(): boolean {
    return this.permissionsService.currentUserCan(
      PermissionAction.Add,
      PermissionType.CustomField
    )
  }

  get canChangeFields(): boolean {
    return this.permissionsService.currentUserCan(
      PermissionAction.Change,
      PermissionType.CustomField
    )
  }

  get canDeleteFields(): boolean {
    return this.permissionsService.currentUserCan(
      PermissionAction.Delete,
      PermissionType.CustomField
    )
  }

  public isFieldUsed(field: CustomField): boolean {
    return !!this.existingFields?.some((e) => e.field === field.id)
  }

  constructor() {
    super()
    this.getFields()
  }

  private getFields() {
    this.customFieldsService
      .listAll()
      .pipe(first(), takeUntil(this.unsubscribeNotifier))
      .subscribe((result) => {
        this.customFields = result.results
        this.updateUnusedFields()
      })
  }

  private updateUnusedFields() {
    this.unusedFields.set(
      this.customFields.filter(
        (f) => !this.existingFields?.find((e) => e.field === f.id)
      )
    )
  }

  onOpenClose(open: boolean) {
    if (open) {
      setTimeout(() => {
        this.listFilterTextInput.nativeElement.focus()
      }, 100)
    } else {
      this.filterText = undefined
      this.cancelRename()
    }
    this.updateUnusedFields()
  }

  addField(field: CustomField) {
    this.added.emit(field)
    this.updateUnusedFields()
  }

  createField(newName: string = null) {
    const modal = this.modalService.open(CustomFieldEditDialogComponent)
    if (newName) modal.componentInstance.object = { name: newName }
    modal.componentInstance.succeeded
      .pipe(takeUntil(this.unsubscribeNotifier))
      .subscribe((newField) => {
        this.toastService.showInfo($localize`Saved field "${newField.name}".`)
        this.customFieldsService.clearCache()
        this.getFields()
        this.created.emit(newField)
        setTimeout(() => this.addField(newField), 100)
      })
    modal.componentInstance.failed
      .pipe(takeUntil(this.unsubscribeNotifier))
      .subscribe((e) => {
        this.toastService.showError($localize`Error saving field.`, e)
      })
  }

  startRename(field: CustomField) {
    if (!this.canChangeFields) return
    this.renamingFieldId = field.id
    this.renameText = field.name
    setTimeout(() => {
      this.renameInput?.nativeElement.focus()
      this.renameInput?.nativeElement.select()
    })
  }

  cancelRename() {
    this.renamingFieldId = null
    this.renameText = undefined
  }

  /**
   * Saves a new name for the field. Only the name is sent, so the data type
   * and other attributes can never be changed from here.
   */
  saveRename(field: CustomField) {
    // enter and the following blur both call this; only handle it once
    if (this.renamingFieldId !== field.id) return
    const name = this.renameText?.trim()
    this.cancelRename()
    if (!name || name === field.name) return
    this.customFieldsService
      .patch({ id: field.id, name } as CustomField)
      .pipe(first(), takeUntil(this.unsubscribeNotifier))
      .subscribe({
        next: (updated) => {
          this.toastService.showInfo($localize`Saved field "${updated.name}".`)
          this.customFieldsService.clearCache()
          this.getFields()
          this.renamed.emit(updated)
        },
        error: (e) => {
          this.toastService.showError($localize`Error saving field.`, e)
        },
      })
  }

  deleteField(field: CustomField) {
    const modal = this.modalService.open(ConfirmDialogComponent, {
      backdrop: 'static',
    })
    modal.componentInstance.title = $localize`Confirm delete field`
    modal.componentInstance.messageBold = $localize`This operation will permanently delete this field.`
    modal.componentInstance.message = $localize`The field "${field.name}" and its values will be removed from all documents. This operation cannot be undone.`
    modal.componentInstance.btnClass = 'btn-danger'
    modal.componentInstance.btnCaption = $localize`Proceed`
    modal.componentInstance.confirmClicked
      .pipe(takeUntil(this.unsubscribeNotifier))
      .subscribe(() => {
        modal.componentInstance.buttonsEnabled = false
        this.customFieldsService.delete(field).subscribe({
          next: () => {
            modal.close()
            this.toastService.showInfo($localize`Deleted field "${field.name}"`)
            this.customFieldsService.clearCache()
            this.getFields()
            this.deleted.emit(field)
          },
          error: (e) => {
            modal.componentInstance.buttonsEnabled = true
            this.toastService.showError(
              $localize`Error deleting field "${field.name}".`,
              e
            )
          },
        })
      })
  }

  getDataTypeLabel(dataType: string) {
    return DATA_TYPE_LABELS.find((l) => l.id === dataType)?.name
  }

  public listFilterEnter() {
    if (this.filteredFields.length === 1) {
      this.addField(this.filteredFields[0])
    } else if (
      this.filterText &&
      this.filteredFields.length === 0 &&
      this.canCreateFields
    ) {
      this.createField(this.filterText)
    }
  }

  private focusNextButtonItem(setFocus: boolean = true) {
    this.keyboardIndex = Math.min(
      this.buttons.length - 1,
      this.keyboardIndex + 1
    )
    if (setFocus) this.setButtonItemFocus()
  }

  focusPreviousButtonItem(setFocus: boolean = true) {
    this.keyboardIndex = Math.max(0, this.keyboardIndex - 1)
    if (setFocus) this.setButtonItemFocus()
  }

  setButtonItemFocus() {
    this.buttons.get(this.keyboardIndex)?.nativeElement.focus()
  }

  public listKeyDown(event: KeyboardEvent) {
    switch (event.key) {
      case 'ArrowDown':
        if (event.target instanceof HTMLInputElement) {
          if (
            !this.filterText ||
            event.target.selectionStart === this.filterText.length
          ) {
            this.keyboardIndex = -1
            this.focusNextButtonItem()
            event.preventDefault()
          }
        } else if (event.target instanceof HTMLButtonElement) {
          this.focusNextButtonItem()
          event.preventDefault()
        }
        break
      case 'ArrowUp':
        if (event.target instanceof HTMLButtonElement) {
          if (this.keyboardIndex === 0) {
            this.listFilterTextInput.nativeElement.focus()
          } else {
            this.focusPreviousButtonItem()
          }
          event.preventDefault()
        }
        break
      case 'Tab':
        // just track the index in case user uses arrows
        if (event.target instanceof HTMLInputElement) {
          this.keyboardIndex = 0
        } else if (event.target instanceof HTMLButtonElement) {
          if (event.shiftKey) {
            if (this.keyboardIndex > 0) {
              this.focusPreviousButtonItem(false)
            }
          } else {
            this.focusNextButtonItem(false)
          }
        }
      default:
        break
    }
  }
}
