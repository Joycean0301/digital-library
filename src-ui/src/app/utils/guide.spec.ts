import { GUIDE_URL, guideLink } from './guide'

describe('guideLink', () => {
  it('links to the guide or one of its sections', () => {
    expect(GUIDE_URL).toBe('huong-dan/')
    expect(guideLink()).toBe('huong-dan/')
    expect(guideLink(null)).toBe('huong-dan/')
    expect(guideLink('phe-duyet')).toBe('huong-dan/#phe-duyet')
  })
})
