import { Component, Input } from '@angular/core'
import { NgbPopoverModule } from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'

export interface HelpBlock {
  /** a paragraph, or a bullet list when `items` is set */
  text?: string
  items?: string[]
}

/**
 * Small "?" button that opens a popover explaining a field. The text is plain
 * text: paragraphs are separated by a blank line, and lines starting with
 * "• " are rendered as a bullet list.
 */
@Component({
  selector: 'pngx-help-tip',
  templateUrl: './help-tip.component.html',
  styleUrls: ['./help-tip.component.scss'],
  imports: [NgbPopoverModule, NgxBootstrapIconsModule],
})
export class HelpTipComponent {
  @Input() title: string

  @Input() set text(value: string) {
    this.blocks = HelpTipComponent.parse(value ?? '')
  }

  blocks: HelpBlock[] = []

  readonly label = $localize`Explanation`

  static parse(text: string): HelpBlock[] {
    return text
      .split(/\n\s*\n/)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.length)
      .map((chunk) => {
        const lines = chunk.split('\n').map((l) => l.trim())
        if (lines.every((l) => l.startsWith('• '))) {
          return { items: lines.map((l) => l.substring(2).trim()) }
        }
        return { text: lines.join(' ') }
      })
  }
}
