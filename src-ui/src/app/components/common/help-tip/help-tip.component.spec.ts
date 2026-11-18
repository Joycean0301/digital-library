import { ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { NgxBootstrapIconsModule, allIcons } from 'ngx-bootstrap-icons'
import { HelpTipComponent } from './help-tip.component'

describe('HelpTipComponent', () => {
  let fixture: ComponentFixture<HelpTipComponent>
  let component: HelpTipComponent

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HelpTipComponent, NgxBootstrapIconsModule.pick(allIcons)],
    })
    fixture = TestBed.createComponent(HelpTipComponent)
    component = fixture.componentInstance
  })

  it('parses paragraphs and bullet lists', () => {
    expect(
      HelpTipComponent.parse('First line\nsame paragraph.\n\n• one\n• two\n\nLast.')
    ).toEqual([
      { text: 'First line same paragraph.' },
      { items: ['one', 'two'] },
      { text: 'Last.' },
    ])
    expect(HelpTipComponent.parse('')).toEqual([])
  })

  it('opens a popover with the text on click', () => {
    component.title = 'Email'
    component.text = 'Dùng để đặt lại mật khẩu.\n\n• Không bắt buộc'
    fixture.detectChanges()
    const button = fixture.debugElement.query(By.css('button.help-tip'))
    expect(button.nativeElement.getAttribute('aria-label')).toEqual(
      'Explanation'
    )
    button.nativeElement.click()
    fixture.detectChanges()
    const popover = document.querySelector('.help-tip-popover')
    expect(popover.textContent).toContain('Email')
    expect(popover.textContent).toContain('Dùng để đặt lại mật khẩu.')
    expect(popover.querySelectorAll('li').length).toEqual(1)
  })
})
