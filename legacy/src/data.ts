import type { Role } from './mannequin';

export type Look = { name: string; headline: string[]; desc: string };
export const LOOKS: Look[] = [
  { name: 'Tech Jacket', headline: ['Built for', 'the storm'], desc: 'Hooded shell with reflective shoulder lines, cargo pockets and buckle straps. Water resistant, light and durable.' },
  { name: 'Long Parka', headline: ['Own the', 'night'], desc: 'Knee-length coat with the hood raised, a cinched belt and one diagonal reflective cut.' },
  { name: 'Field Vest', headline: ['Carry', 'it all'], desc: 'Load vest over bare arms with six front pouches and tapered trousers.' },
  { name: 'Team Jersey', headline: ['Match', 'day'], desc: 'Short-sleeve jersey with side panels and the rose mark across the chest.' },
];

export type ColorId = 'black' | 'grey' | 'white' | 'red';
export type Palette = Record<Role, string> & { label: string; wall: string; word: string; ink: string };
export const COLORS: Record<ColorId, Palette> = {
  black: { label: 'Black', wall: '#303238', word: '#484b53', ink: '#f1f2f4', cloth: '#1b1c20', trim: '#292b30', panel: '#3a3d44', accent: '#e4e7ec', light: '#d7d9dd', pants: '#141518', shoe: '#0c0c0e', skin: '#0c0c0e' },
  grey: { label: 'Grey', wall: '#94979d', word: '#777a81', ink: '#101113', cloth: '#6c6f75', trim: '#54575d', panel: '#7d8086', accent: '#f2f3f5', light: '#dcdee2', pants: '#5d6066', shoe: '#3c3e43', skin: '#484a50' },
  white: { label: 'White', wall: '#d9d6cf', word: '#b4b1aa', ink: '#171716', cloth: '#e8e5de', trim: '#c6c3bc', panel: '#d8d5ce', accent: '#77756f', light: '#f5f3ee', pants: '#dedbd4', shoe: '#c9c6bf', skin: '#cfccc5' },
  red: { label: 'Red', wall: '#b83620', word: '#d65035', ink: '#fff2ec', cloth: '#a32716', trim: '#771a0d', panel: '#b6301d', accent: '#f2d6cc', light: '#e8d5ce', pants: '#8e2012', shoe: '#5c140a', skin: '#54120a' },
};
