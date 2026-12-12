import { Injectable, signal } from '@angular/core'
import { ObjectWithPermissions } from '../data/object-with-permissions'
import { User } from '../data/user'

export enum PermissionAction {
  Add = 'add',
  View = 'view',
  Change = 'change',
  Delete = 'delete',
  Approve = 'approve',
  Bypass = 'bypass',
  Download = 'download',
}

export enum PermissionType {
  Document = '%s_document',
  Tag = '%s_tag',
  Correspondent = '%s_correspondent',
  DocumentType = '%s_documenttype',
  StoragePath = '%s_storagepath',
  SavedView = '%s_savedview',
  PaperlessTask = '%s_paperlesstask',
  AppConfig = '%s_applicationconfiguration',
  UISettings = '%s_uisettings',
  History = '%s_logentry',
  Note = '%s_note',
  MailAccount = '%s_mailaccount',
  MailRule = '%s_mailrule',
  User = '%s_user',
  Group = '%s_group',
  ShareLink = '%s_sharelink',
  CustomField = '%s_customfield',
  // Single-action pseudo-types for the approval workflow. Their string has no
  // "%s" placeholder, so getPermissionCode() always yields the fixed codename
  // regardless of the action it is combined with.
  DocumentApprove = 'approve_document', // grants approve_document (approve/reject)
  DocumentApproval = '%s_document_approval', // + Bypass => bypass_document_approval
  // Single-action pseudo-type: getting a document's file out of the system
  // (download, print, bulk download, e-mail, share links).
  DocumentDownload = 'download_document', // grants download_document
  Workflow = '%s_workflow',
  ProcessedMail = '%s_processedmail',
  GlobalStatistics = '%s_global_statistics',
  SystemMonitoring = '%s_system_monitoring',
}

@Injectable({
  providedIn: 'root',
})
export class PermissionsService {
  private permissions: string[]
  private currentUser: User
  private readonly permissionsVersion = signal(0)

  public initialize(permissions: string[], currentUser: User) {
    this.permissions = permissions
    this.currentUser = currentUser
    this.permissionsVersion.update((version) => version + 1)
  }

  public currentUserCan(
    action: PermissionAction,
    type: PermissionType
  ): boolean {
    this.permissionsVersion()
    // Correspondents are disabled in this product: nobody, not even a
    // superuser, gets to see or edit them, so every gated entry point hides.
    if (type === PermissionType.Correspondent) return false
    return (
      this.currentUser?.is_superuser ||
      this.permissions?.includes(this.getPermissionCode(action, type))
    )
  }

  public isAdmin(): boolean {
    return this.currentUser?.is_staff
  }

  public isSuperUser(): boolean {
    return this.currentUser?.is_superuser
  }

  /** Ids of the groups the current user belongs to. */
  public currentUserGroups(): number[] {
    return this.currentUser?.groups ?? []
  }

  public currentUserOwnsObject(object: ObjectWithPermissions): boolean {
    return (
      !object ||
      !object.owner ||
      this.currentUser.is_superuser ||
      object.owner === this.currentUser.id
    )
  }

  public currentUserHasObjectPermissions(
    action: string,
    object: ObjectWithPermissions
  ): boolean {
    if (action === PermissionAction.View) {
      return (
        this.currentUserOwnsObject(object) ||
        object.permissions?.view.users.includes(this.currentUser.id) ||
        object.permissions?.view.groups.filter((g) =>
          this.currentUser.groups.includes(g)
        ).length > 0
      )
    } else if (action === PermissionAction.Change) {
      return (
        this.currentUserOwnsObject(object) ||
        object.user_can_change ||
        object.permissions?.change.users.includes(this.currentUser.id) ||
        object.permissions?.change.groups.filter((g) =>
          this.currentUser.groups.includes(g)
        ).length > 0
      )
    }
  }

  public getPermissionCode(
    action: PermissionAction,
    type: PermissionType
  ): string {
    return type.replace('%s', action)
  }

  public getPermissionKeys(permissionStr: string): {
    actionKey: string
    typeKey: string
  } {
    // approve_document is a single-action pseudo-type: the generic matcher below
    // would resolve it to Document/Approve, so route it explicitly instead.
    if (permissionStr === (PermissionType.DocumentApprove as string)) {
      return { actionKey: 'Approve', typeKey: 'DocumentApprove' }
    }
    if (permissionStr === (PermissionType.DocumentDownload as string)) {
      return { actionKey: 'Download', typeKey: 'DocumentDownload' }
    }
    let typeKey
    let actionKey
    const actionIndex = Object.values(PermissionAction).findIndex((action) =>
      permissionStr.startsWith(`${action}_`)
    )
    if (actionIndex > -1) {
      const action = Object.values(PermissionAction)[actionIndex]
      actionKey = Object.keys(PermissionAction)[actionIndex]
      const typeIndex = Object.values(PermissionType).indexOf(
        permissionStr.replace(`${action}_`, '%s_') as PermissionType
      )
      if (typeIndex > -1) {
        typeKey = Object.keys(PermissionType)[typeIndex]
      }
    }

    return { actionKey, typeKey }
  }
}
