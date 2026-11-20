import { AppNotification } from './notification'

export interface WebsocketNotificationMessage {
  recipient_id: number
  notification: AppNotification
}
