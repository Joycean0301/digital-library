import { Component, forwardRef, inject, Input, OnInit } from '@angular/core'
import {
  AbstractControl,
  ControlValueAccessor,
  FormControl,
  FormGroup,
  FormsModule,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
} from '@angular/forms'
import { NgbPopoverModule } from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { SETTINGS_KEYS } from 'src/app/data/ui-settings'
import {
  PermissionAction,
  PermissionsService,
  PermissionType,
} from 'src/app/services/permissions.service'
import { SettingsService } from 'src/app/services/settings.service'
import { PERMISSIONS_HELP } from '../../admin/users-groups/user-help'
import { ComponentWithPermissions } from '../../with-permissions/with-permissions.component'
import { HelpTipComponent } from '../help-tip/help-tip.component'

@Component({
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => PermissionsSelectComponent),
      multi: true,
    },
  ],
  selector: 'pngx-permissions-select',
  templateUrl: './permissions-select.component.html',
  styleUrls: ['./permissions-select.component.scss'],
  imports: [
    NgxBootstrapIconsModule,
    NgbPopoverModule,
    FormsModule,
    ReactiveFormsModule,
    HelpTipComponent,
  ],
})
export class PermissionsSelectComponent
  extends ComponentWithPermissions
  implements OnInit, ControlValueAccessor
{
  private readonly permissionsService = inject(PermissionsService)
  private readonly settingsService = inject(SettingsService)

  @Input()
  title: string = 'Permissions'

  @Input()
  error: string

  permissions: string[]

  form = new FormGroup({})

  typesWithAllActions: Set<string> = new Set()

  // The grid renders one checkbox column per standard action. Approve/Bypass are
  // deliberately excluded here: their pseudo-types show only the "All" toggle.
  public readonly standardActions: { key: string; value: PermissionAction }[] = [
    { key: 'Add', value: PermissionAction.Add },
    { key: 'Change', value: PermissionAction.Change },
    { key: 'Delete', value: PermissionAction.Delete },
    { key: 'View', value: PermissionAction.View },
  ]

  // Display names for every permission type (the enum keys are not
  // user-facing), including the single-action pseudo-types.
  private readonly typeLabels: { [key: string]: string } = {
    Document: $localize`Documents`,
    Tag: $localize`Tags`,
    Correspondent: $localize`Correspondents`,
    DocumentType: $localize`Document types`,
    StoragePath: $localize`Storage paths`,
    SavedView: $localize`Saved views`,
    PaperlessTask: $localize`Tasks`,
    AppConfig: $localize`Application configuration`,
    UISettings: $localize`UI settings`,
    History: $localize`History`,
    Note: $localize`Notes`,
    MailAccount: $localize`Mail accounts`,
    MailRule: $localize`Mail rules`,
    User: $localize`Users`,
    Group: $localize`Groups`,
    ShareLink: $localize`Share links`,
    CustomField: $localize`Custom fields`,
    DocumentApprove: $localize`Approval`,
    DocumentApproval: $localize`Bypass approval`,
    DocumentDownload: $localize`Download documents`,
    Workflow: $localize`Workflows`,
    ProcessedMail: $localize`Processed mail`,
    GlobalStatistics: $localize`Global statistics`,
    SystemMonitoring: $localize`System monitoring`,
  }

  public getTypeLabel(typeKey: string): string {
    return this.typeLabels[typeKey] ?? typeKey
  }

  readonly help = PERMISSIONS_HELP

  public getTypeHelp(typeKey: string): string {
    return PERMISSIONS_HELP.types[typeKey] ?? ''
  }

  public getColumnHelp(actionKey: string): string {
    return (
      {
        Add: PERMISSIONS_HELP.columnAdd,
        Change: PERMISSIONS_HELP.columnChange,
        Delete: PERMISSIONS_HELP.columnDelete,
        View: PERMISSIONS_HELP.columnView,
      }[actionKey] ?? ''
    )
  }

  _inheritedPermissions: string[] = []

  @Input()
  set inheritedPermissions(inherited: string[]) {
    // remove <app_label>. from permission strings
    const newInheritedPermissions = inherited?.length
      ? inherited.map((p) => p.replace(/^\w+\./g, ''))
      : []

    if (this._inheritedPermissions !== newInheritedPermissions) {
      this._inheritedPermissions = newInheritedPermissions
      this.writeValue(this.permissions) // updates visual checks etc.
    }

    this.updateDisabledStates()
  }

  inheritedWarning: string = $localize`Inherited from group`

  public allowedTypes = Object.keys(PermissionType)

  constructor() {
    super()
    if (!this.settingsService.get(SETTINGS_KEYS.AUDITLOG_ENABLED)) {
      this.allowedTypes.splice(this.allowedTypes.indexOf('History'), 1)
    }
    // Correspondents, storage paths, mail import and workflows are disabled in this product
    for (const hidden of [
      'Correspondent',
      'StoragePath',
      'MailAccount',
      'MailRule',
      'ProcessedMail',
      'Workflow',
    ]) {
      this.allowedTypes.splice(this.allowedTypes.indexOf(hidden), 1)
    }
    this.allowedTypes.forEach((type) => {
      const control = new FormGroup({})
      for (const action of Object.keys(PermissionAction)) {
        control.addControl(action, new FormControl(null))
      }
      this.form.addControl(type, control)
    })
  }

  writeValue(permissions: string[]): void {
    if (this.permissions === permissions) {
      return
    }

    this.permissions = permissions ?? []
    const allPerms = this._inheritedPermissions.concat(this.permissions)

    allPerms.forEach((permissionStr) => {
      const { actionKey, typeKey } =
        this.permissionsService.getPermissionKeys(permissionStr)

      if (actionKey && typeKey) {
        this.form
          .get(typeKey)
          ?.get(actionKey)
          ?.patchValue(true, { emitEvent: false })
      }
    })
    this.allowedTypes.forEach((type) => {
      if (this.typeHasAllActionsSelected(type)) {
        this.typesWithAllActions.add(type)
      } else {
        this.typesWithAllActions.delete(type)
      }
    })

    this.updateDisabledStates()
  }

  onChange = (newValue: string[]) => {}

  onTouched = () => {}

  disabled: boolean = false

  registerOnChange(fn: any): void {
    this.onChange = fn
  }

  registerOnTouched(fn: any): void {
    this.onTouched = fn
  }

  setDisabledState?(isDisabled: boolean): void {
    this.disabled = isDisabled
  }

  ngOnInit(): void {
    this.form.valueChanges.subscribe((newValue) => {
      let permissions = []
      Object.entries(newValue).forEach(([typeKey, typeValue]) => {
        const selectedActions = Object.entries(typeValue).filter(
          ([actionKey, actionValue]) =>
            actionValue &&
            this.isActionSupported(
              PermissionType[typeKey],
              PermissionAction[actionKey]
            )
        )

        selectedActions.forEach(([actionKey]) => {
          permissions.push(
            (PermissionType[typeKey] as string).replace(
              '%s',
              PermissionAction[actionKey]
            )
          )
        })

        if (this.typeHasAllActionsSelected(typeKey)) {
          this.typesWithAllActions.add(typeKey)
        } else {
          this.typesWithAllActions.delete(typeKey)
        }
      })

      this.onChange(
        permissions.filter((p) => !this._inheritedPermissions.includes(p))
      )
    })

    this.updateDisabledStates()
  }

  toggleAll(event, type) {
    const typeGroup = this.form.get(type)
    Object.keys(PermissionAction)
      .filter((action) =>
        this.isActionSupported(PermissionType[type], PermissionAction[action])
      )
      .forEach((action) => {
        typeGroup.get(action).patchValue(event.target.checked)
      })

    if (this.typeHasAllActionsSelected(type)) {
      this.typesWithAllActions.add(type)
    } else {
      this.typesWithAllActions.delete(type)
    }
  }

  isInherited(typeKey: string, actionKey: string = null) {
    if (this._inheritedPermissions.length == 0) return false
    else if (actionKey) {
      return this._inheritedPermissions.includes(
        this.permissionsService.getPermissionCode(
          PermissionAction[actionKey],
          PermissionType[typeKey]
        )
      )
    } else {
      return Object.keys(PermissionAction)
        .filter((action) =>
          this.isActionSupported(
            PermissionType[typeKey],
            PermissionAction[action]
          )
        )
        .every((action) => {
          return this._inheritedPermissions.includes(
            this.permissionsService.getPermissionCode(
              PermissionAction[action],
              PermissionType[typeKey]
            )
          )
        })
    }
  }

  updateDisabledStates() {
    this.allowedTypes.forEach((type) => {
      const control = this.form.get(type)
      let actionControl: AbstractControl
      for (const action of Object.keys(PermissionAction)) {
        actionControl = control.get(action)
        if (
          !this.isActionSupported(
            PermissionType[type],
            PermissionAction[action]
          )
        ) {
          actionControl.patchValue(false, { emitEvent: false })
          actionControl.disable({ emitEvent: false })
          continue
        }

        this.isInherited(type, action) || this.disabled
          ? actionControl.disable({ emitEvent: false })
          : actionControl.enable({ emitEvent: false })
      }
    })
  }

  public isActionSupported(
    type: PermissionType,
    action: PermissionAction
  ): boolean {
    // Global statistics and system status only support view
    if (
      type === PermissionType.GlobalStatistics ||
      type === PermissionType.SystemMonitoring
    ) {
      return action === PermissionAction.View
    }

    // Approval workflow permissions are single-action pseudo-types: each row
    // supports exactly one action, so it renders as a lone "All" toggle.
    if (type === PermissionType.DocumentApprove) {
      return action === PermissionAction.Approve
    }
    if (type === PermissionType.DocumentApproval) {
      return action === PermissionAction.Bypass
    }
    if (type === PermissionType.DocumentDownload) {
      return action === PermissionAction.Download
    }

    // Approve/Bypass/Download exist only on the pseudo-types above.
    if (
      action === PermissionAction.Approve ||
      action === PermissionAction.Bypass ||
      action === PermissionAction.Download
    ) {
      return false
    }

    return true
  }

  private typeHasAllActionsSelected(typeKey: string): boolean {
    return Object.keys(PermissionAction)
      .filter((action) =>
        this.isActionSupported(
          PermissionType[typeKey],
          PermissionAction[action]
        )
      )
      .every((action) => !!this.form.get(typeKey)?.get(action)?.value)
  }
}
