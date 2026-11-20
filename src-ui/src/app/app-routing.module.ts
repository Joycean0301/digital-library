import { NgModule } from '@angular/core'
import { RouterModule, Routes } from '@angular/router'
import { ApprovalQueueComponent } from './components/admin/approval-queue/approval-queue.component'
import { ConfigComponent } from './components/admin/config/config.component'
import { LogsComponent } from './components/admin/logs/logs.component'
import { SettingsComponent } from './components/admin/settings/settings.component'
import { TasksComponent } from './components/admin/tasks/tasks.component'
import { TrashComponent } from './components/admin/trash/trash.component'
import { UsersAndGroupsComponent } from './components/admin/users-groups/users-groups.component'
import { AnalyticsComponent } from './components/analytics/analytics.component'
import { AppFrameComponent } from './components/app-frame/app-frame.component'
import { AssistantComponent } from './components/assistant/assistant.component'
import { DocumentAsnComponent } from './components/document-asn/document-asn.component'
import { DocumentDetailComponent } from './components/document-detail/document-detail.component'
import { DocumentListComponent } from './components/document-list/document-list.component'
import { DocumentAttributesComponent } from './components/manage/document-attributes/document-attributes.component'
import { DuplicatesComponent } from './components/manage/duplicates/duplicates.component'
import { SavedViewsComponent } from './components/manage/saved-views/saved-views.component'
import { NotFoundComponent } from './components/not-found/not-found.component'
import { UploadComponent } from './components/upload/upload.component'
import { DirtyDocGuard } from './guards/dirty-doc.guard'
import { DirtyFormGuard } from './guards/dirty-form.guard'
import { DirtySavedViewGuard } from './guards/dirty-saved-view.guard'
import { PermissionsGuard } from './guards/permissions.guard'
import {
  PermissionAction,
  PermissionType,
} from './services/permissions.service'

export const routes: Routes = [
  { path: '', redirectTo: 'documents', pathMatch: 'full' },
  {
    path: '',
    component: AppFrameComponent,
    canDeactivate: [DirtyDocGuard],
    children: [
      // the dashboard is removed in this product; documents is the home page
      {
        path: 'dashboard',
        redirectTo: '/documents',
      },
      {
        path: 'documents',
        component: DocumentListComponent,
        canDeactivate: [DirtySavedViewGuard],
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'DocumentListComponent',
        },
      },
      {
        path: 'upload',
        component: UploadComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.Add,
            type: PermissionType.Document,
          },
          componentName: 'UploadComponent',
        },
      },
      {
        path: 'analytics',
        component: AnalyticsComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'AnalyticsComponent',
        },
      },
      {
        path: 'assistant',
        component: AssistantComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'AssistantComponent',
        },
      },
      {
        path: 'view/:id',
        component: DocumentListComponent,
        canDeactivate: [DirtySavedViewGuard],
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.SavedView,
          },
          componentName: 'DocumentListComponent',
        },
      },
      {
        path: 'documents/:id',
        component: DocumentDetailComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'DocumentDetailComponent',
        },
      },
      {
        path: 'documents/:id/:section',
        component: DocumentDetailComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'DocumentDetailComponent',
        },
      },
      {
        path: 'asn/:id',
        component: DocumentAsnComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'DocumentAsnComponent',
        },
      },
      {
        path: 'attributes',
        component: DocumentAttributesComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermissionAny: [
            { action: PermissionAction.View, type: PermissionType.Tag },
            {
              action: PermissionAction.View,
              type: PermissionType.Correspondent,
            },
            {
              action: PermissionAction.View,
              type: PermissionType.DocumentType,
            },
            { action: PermissionAction.View, type: PermissionType.CustomField },
          ],
          componentName: 'DocumentAttributesComponent',
        },
      },
      {
        path: 'attributes/:section',
        component: DocumentAttributesComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermissionAny: [
            { action: PermissionAction.View, type: PermissionType.Tag },
            {
              action: PermissionAction.View,
              type: PermissionType.Correspondent,
            },
            {
              action: PermissionAction.View,
              type: PermissionType.DocumentType,
            },
            { action: PermissionAction.View, type: PermissionType.CustomField },
          ],
          componentName: 'DocumentAttributesComponent',
        },
      },
      {
        path: 'documentproperties',
        redirectTo: '/attributes',
        pathMatch: 'full',
      },
      {
        path: 'documentproperties/:section',
        redirectTo: '/attributes/:section',
        pathMatch: 'full',
      },
      {
        path: 'tags',
        redirectTo: '/attributes/tags',
        pathMatch: 'full',
      },
      {
        path: 'correspondents',
        redirectTo: '/attributes/correspondents',
        pathMatch: 'full',
      },
      {
        path: 'documenttypes',
        redirectTo: '/attributes/documenttypes',
        pathMatch: 'full',
      },
      {
        path: 'storagepaths',
        redirectTo: '/attributes',
        pathMatch: 'full',
      },
      {
        path: 'logs',
        component: LogsComponent,
        canActivate: [PermissionsGuard],
        data: {
          requireAdmin: true,
          componentName: 'LogsComponent',
        },
      },
      {
        path: 'duplicates',
        component: DuplicatesComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'DuplicatesComponent',
        },
      },
      {
        path: 'trash',
        component: TrashComponent,
        canActivate: [PermissionsGuard],
        data: {
          // owners restore their own trashed documents (e.g. ones rejected in
          // the approval queue); deleting permanently needs Delete
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.Document,
          },
          componentName: 'TrashComponent',
        },
      },
      {
        path: 'approvals',
        component: ApprovalQueueComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.Approve,
            type: PermissionType.Document,
          },
          componentName: 'ApprovalQueueComponent',
        },
      },
      // redirect old paths
      // mail import and workflows are disabled in this product
      {
        path: 'settings/mail',
        redirectTo: '/documents',
      },
      {
        path: 'mail',
        redirectTo: '/documents',
      },
      {
        path: 'workflows',
        redirectTo: '/documents',
      },
      {
        path: 'settings/usersgroups',
        redirectTo: '/usersgroups',
      },
      {
        path: 'settings/savedviews',
        redirectTo: '/savedviews',
      },
      {
        path: 'settings',
        component: SettingsComponent,
        canDeactivate: [DirtyFormGuard],
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.Change,
            type: PermissionType.UISettings,
          },
          componentName: 'SettingsComponent',
        },
      },
      {
        path: 'settings/:section',
        component: SettingsComponent,
        canDeactivate: [DirtyFormGuard],
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.UISettings,
          },
          componentName: 'SettingsComponent',
        },
      },
      {
        path: 'config',
        component: ConfigComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.Change,
            type: PermissionType.AppConfig,
          },
          componentName: 'ConfigComponent',
        },
      },
      {
        path: 'tasks',
        component: TasksComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.PaperlessTask,
          },
          componentName: 'TasksComponent',
        },
      },
      {
        path: 'customfields',
        redirectTo: '/attributes/customfields',
        pathMatch: 'full',
      },
      {
        path: 'usersgroups',
        component: UsersAndGroupsComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.User,
          },
          componentName: 'UsersAndGroupsComponent',
        },
      },
      {
        path: 'savedviews',
        component: SavedViewsComponent,
        canActivate: [PermissionsGuard],
        data: {
          requiredPermission: {
            action: PermissionAction.View,
            type: PermissionType.SavedView,
          },
          componentName: 'SavedViewsComponent',
        },
      },
    ],
  },

  { path: '404', component: NotFoundComponent },
  { path: '**', redirectTo: '/404', pathMatch: 'full' },
]

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule],
})
export class AppRoutingModule {}
