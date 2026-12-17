import { describe, expect, it } from 'vitest';
import { getMenuVisual } from '../menuVisuals';

describe('getMenuVisual', () => {
  it.each([
    ['Mercimek Çorbası', '🥣'],
    ['Adana Kebap', '🍢'],
    ['Fırın Sütlaç', '🍮'],
    ['Türk Kahvesi', '☕'],
    ['Paçanga Böreği', '🥐'],
    ['Su', '💧'],
    ['Tatlılar', '🍯'],
    ['İçecekler', '💧'],
  ])('%s için %s simgesini seçer', (name, emoji) => {
    expect(getMenuVisual(name).emoji).toBe(emoji);
  });

  it('kısa sözcükleri başka adların içinde aramaz', () => {
    expect(getMenuVisual('Sucuklu Tost').emoji).toBe('🍽️');
  });

  it('tanımadığı ad için genel simge ve değişmeyen bir renk verir', () => {
    const visual = getMenuVisual('Şefin Seçimi');
    expect(visual.emoji).toBe('🍽️');
    expect(getMenuVisual('Şefin Seçimi')).toEqual(visual);
  });
});
