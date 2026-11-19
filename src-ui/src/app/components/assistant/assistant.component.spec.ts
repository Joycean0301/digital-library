import { ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter } from '@angular/router'
import { allIcons, NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { of } from 'rxjs'
import { AssistantService } from 'src/app/services/assistant.service'
import {
  AssistantComponent,
  THINKING_DELAY_MS,
  toBlocks,
} from './assistant.component'

const ANSWER = `Một hai ba bốn.

• mục một
• mục hai`

describe('AssistantComponent', () => {
  let fixture: ComponentFixture<AssistantComponent>
  let component: AssistantComponent
  let replySpy: jest.SpyInstance

  beforeEach(() => {
    jest.useFakeTimers()
    TestBed.configureTestingModule({
      imports: [AssistantComponent, NgxBootstrapIconsModule.pick(allIcons)],
      providers: [
        provideRouter([]),
        {
          provide: AssistantService,
          useValue: { reply: jest.fn() },
        },
      ],
    })
    replySpy = jest.spyOn(TestBed.inject(AssistantService), 'reply')
    replySpy.mockReturnValue(
      of({
        intent: 'test',
        text: ANSWER,
        links: [{ label: 'Trang', url: '/upload' }],
      })
    )
    fixture = TestBed.createComponent(AssistantComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  function query(selector: string) {
    return fixture.debugElement.query(By.css(selector))
  }

  function assistantText(): string {
    return query('.assistant-body').nativeElement.textContent
  }

  it('splits text into paragraphs and lists', () => {
    expect(toBlocks(ANSWER)).toEqual([
      { kind: 'paragraph', text: 'Một hai ba bốn.' },
      { kind: 'list', items: ['mục một', 'mục hai'] },
    ])
    expect(toBlocks('a\nb\n• c\nd')).toEqual([
      { kind: 'paragraph', text: 'a b' },
      { kind: 'list', items: ['c'] },
      { kind: 'paragraph', text: 'd' },
    ])
  })

  it('shows suggestions and sends one when clicked', () => {
    const suggestions = fixture.debugElement.queryAll(By.css('.suggestion'))
    expect(suggestions).toHaveLength(4)
    suggestions[0].nativeElement.click()
    fixture.detectChanges()
    expect(replySpy).toHaveBeenCalledWith(component.suggestions[0])
    expect(query('.user-bubble').nativeElement.textContent).toContain(
      component.suggestions[0]
    )
  })

  it('streams the answer word by word', () => {
    component.send('Xin chào')
    fixture.detectChanges()
    expect(query('.thinking')).not.toBeNull()
    expect(query('.stop-btn')).not.toBeNull()

    jest.advanceTimersByTime(THINKING_DELAY_MS)
    fixture.detectChanges()
    expect(query('.thinking')).toBeNull()
    expect(assistantText()).toContain('Một')
    expect(assistantText()).not.toContain('bốn')
    expect(query('.cursor')).not.toBeNull()
    expect(query('.assistant-links')).toBeNull()

    jest.advanceTimersByTime(5000)
    fixture.detectChanges()
    expect(assistantText()).toContain('Một hai ba bốn.')
    expect(assistantText()).toContain('mục hai')
    expect(query('.cursor')).toBeNull()
    expect(query('.stop-btn')).toBeNull()
    expect(component.streaming()).toBe(false)
    const link = query('.assistant-links a').nativeElement
    expect(link.getAttribute('href')).toBe('/upload')
  })

  it('does not send empty text or while streaming', () => {
    component.send('   ')
    expect(replySpy).not.toHaveBeenCalled()
    component.send('một')
    component.send('hai')
    expect(replySpy).toHaveBeenCalledTimes(1)
  })

  it('stops and keeps the partial text', () => {
    component.send('Xin chào')
    jest.advanceTimersByTime(THINKING_DELAY_MS + 1)
    fixture.detectChanges()
    query('.stop-btn').nativeElement.click()
    fixture.detectChanges()
    const text = assistantText()
    expect(text).toContain('Một')
    jest.advanceTimersByTime(5000)
    fixture.detectChanges()
    expect(assistantText()).toEqual(text)
    expect(component.streaming()).toBe(false)
    expect(query('.assistant-links')).toBeNull()
  })

  it('sends on Enter but not on Shift+Enter', () => {
    component.input.set('câu hỏi')
    const shift = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true })
    component.onKeydown(shift)
    expect(replySpy).not.toHaveBeenCalled()
    const enter = new KeyboardEvent('keydown', { key: 'Enter' })
    const prevent = jest.spyOn(enter, 'preventDefault')
    component.onKeydown(enter)
    expect(prevent).toHaveBeenCalled()
    expect(replySpy).toHaveBeenCalledWith('câu hỏi')
    expect(component.input()).toBe('')
  })

  it('starts a new chat', () => {
    component.send('Xin chào')
    fixture.detectChanges()
    query('.new-chat').nativeElement.click()
    fixture.detectChanges()
    expect(component.messages()).toEqual([])
    expect(query('.suggestion')).not.toBeNull()
    jest.advanceTimersByTime(5000)
    expect(component.messages()).toEqual([])
  })

  it('sends from the composer form', () => {
    const textarea = query('.composer-input').nativeElement
    textarea.value = 'tải lên'
    textarea.dispatchEvent(new Event('input'))
    fixture.detectChanges()
    expect(query('.send-btn').nativeElement.disabled).toBe(false)
    query('.send-btn').nativeElement.click()
    expect(replySpy).toHaveBeenCalledWith('tải lên')
  })
})
