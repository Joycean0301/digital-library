import { NgTemplateOutlet } from '@angular/common'
import {
  Component,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterModule } from '@angular/router'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first, Subscription } from 'rxjs'
import {
  AssistantLink,
  AssistantService,
  SUGGESTIONS,
} from 'src/app/services/assistant.service'
import { PageHeaderComponent } from '../common/page-header/page-header.component'

export interface AssistantMessage {
  id: number
  role: 'user' | 'assistant'
  text: string
  /** Assistant: still writing (thinking when the text is empty). */
  streaming?: boolean
  links?: AssistantLink[]
}

export type MessageBlock =
  { kind: 'paragraph'; text: string } | { kind: 'list'; items: string[] }

/** Delay before the first word, like a model "thinking". */
export const THINKING_DELAY_MS = 500
/** Base delay between two streamed words (plus a little jitter). */
export const TOKEN_DELAY_MS = 30

/** Blank line = paragraph; lines starting with "• " = list items. */
export function toBlocks(text: string): MessageBlock[] {
  const blocks: MessageBlock[] = []
  for (const chunk of text.split(/\n\s*\n/)) {
    const lines = chunk.split('\n').filter((l) => l.trim())
    let paragraph: string[] = []
    let list: string[] = []
    const flushParagraph = () => {
      if (paragraph.length) {
        blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
        paragraph = []
      }
    }
    const flushList = () => {
      if (list.length) {
        blocks.push({ kind: 'list', items: list })
        list = []
      }
    }
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed.startsWith('•')) {
        flushParagraph()
        list.push(trimmed.replace(/^•\s*/, ''))
      } else {
        flushList()
        paragraph.push(trimmed)
      }
    }
    flushParagraph()
    flushList()
  }
  return blocks
}

@Component({
  selector: 'pngx-assistant',
  templateUrl: './assistant.component.html',
  styleUrls: ['./assistant.component.scss'],
  imports: [
    PageHeaderComponent,
    NgTemplateOutlet,
    FormsModule,
    RouterModule,
    NgxBootstrapIconsModule,
  ],
})
export class AssistantComponent implements OnDestroy {
  private readonly assistantService = inject(AssistantService)

  readonly suggestions = SUGGESTIONS
  readonly messages = signal<AssistantMessage[]>([])
  readonly input = signal('')
  readonly streaming = signal(false)

  @ViewChild('scrollAnchor') scrollAnchor: ElementRef<HTMLDivElement>
  @ViewChild('composer') composer: ElementRef<HTMLTextAreaElement>

  private nextId = 1
  private timer: ReturnType<typeof setTimeout> = null
  private replySubscription: Subscription = null

  ngOnDestroy(): void {
    this.cancel()
  }

  send(text: string = this.input()): void {
    const question = text.trim()
    if (!question || this.streaming()) return

    const answer: AssistantMessage = {
      id: this.nextId + 1,
      role: 'assistant',
      text: '',
      streaming: true,
    }
    this.messages.update((messages) => [
      ...messages,
      { id: this.nextId, role: 'user', text: question },
      answer,
    ])
    this.nextId += 2
    this.input.set('')
    this.resizeComposer()
    this.streaming.set(true)
    this.scrollToBottom()

    this.replySubscription = this.assistantService
      .reply(question)
      .pipe(first())
      .subscribe((reply) => {
        this.timer = setTimeout(
          () =>
            this.stream(
              answer.id,
              reply.text.match(/\S+\s*/g) ?? [],
              reply.links
            ),
          THINKING_DELAY_MS
        )
      })
  }

  /** Append one word at a time, then show the links. */
  private stream(id: number, tokens: string[], links?: AssistantLink[]): void {
    if (!tokens.length) {
      this.updateMessage(id, { streaming: false, links })
      this.finish()
      return
    }
    const [token, ...rest] = tokens
    this.updateMessage(id, (message) => ({ text: message.text + token }))
    this.scrollToBottom()
    const jitter = Math.floor(Math.random() * TOKEN_DELAY_MS)
    this.timer = setTimeout(
      () => this.stream(id, rest, links),
      TOKEN_DELAY_MS + jitter
    )
  }

  /** Stop writing; the text written so far stays. */
  stop(): void {
    this.cancel()
    this.messages.update((messages) =>
      messages.map((m) => (m.streaming ? { ...m, streaming: false } : m))
    )
    this.finish()
  }

  newChat(): void {
    this.cancel()
    this.messages.set([])
    this.input.set('')
    this.finish()
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      this.send()
    }
  }

  onInput(value: string): void {
    this.input.set(value)
    this.resizeComposer()
  }

  blocks(message: AssistantMessage): MessageBlock[] {
    return toBlocks(message.text)
  }

  private updateMessage(
    id: number,
    change:
      | Partial<AssistantMessage>
      | ((message: AssistantMessage) => Partial<AssistantMessage>)
  ): void {
    this.messages.update((messages) =>
      messages.map((m) =>
        m.id === id
          ? { ...m, ...(typeof change === 'function' ? change(m) : change) }
          : m
      )
    )
  }

  private cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.replySubscription?.unsubscribe()
    this.replySubscription = null
  }

  private finish(): void {
    this.streaming.set(false)
    setTimeout(() => this.composer?.nativeElement.focus())
  }

  private resizeComposer(): void {
    const textarea = this.composer?.nativeElement
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`
  }

  private scrollToBottom(): void {
    setTimeout(() =>
      this.scrollAnchor?.nativeElement.scrollIntoView?.({ block: 'end' })
    )
  }
}
