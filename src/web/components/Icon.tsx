const PATHS = {
  today: 'M3 5.5A1.5 1.5 0 0 1 4.5 4h11A1.5 1.5 0 0 1 17 5.5v10a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15.5zM3 8.5h14M7 2.5v3M13 2.5v3',
  library: 'M4 3.5v13M8 3.5v13M4 3.5h4M4 16.5h4M11.2 4.3l3.4-.9 2.9 12.2-3.4.9z',
  progress: 'M3.5 16.5h13M5.5 13V9.5M10 13V4M14.5 13V7',
  settings: 'M3 6h7M14 6h3M3 14h3M10 14h7M12 4v4M8 12v4',
  green: 'm4.5 10.5 3.5 3.5 7.5-8', yellow: 'M3.5 11.5c2-4 4.300-4 6.500-1.500s4.500 2.500 6.500-1.500', red: 'M15.500 7.500A6 6 0 1 0 16 11M15.800 3.800v4h-4',
  more: 'M5 10h.01M10 10h.01M15 10h.01', out: 'M8 5H5v10h10v-3M11 4h5v5M15.500 4.500 9 11', plus: 'M10 4.500v11M4.500 10h11', pause: 'M7.500 5v10M12.500 5v10', play: 'M7 4.500v11l8.500-5.500z', skip: 'M5 5l6 5-6 5zM14.500 5v10',
  sun: 'M10 6.750a3.250 3.250 0 1 0 0 6.500 3.250 3.250 0 0 0 0-6.500ZM10 2.500v1.250M10 16.250v1.250M2.500 10h1.250M16.250 10h1.250M4.700 4.700l.9.9M14.400 14.400l.9.9M4.700 15.300l.9-.9M14.400 5.600l.9-.9', moon: 'M16.500 11.600A6.750 6.750 0 1 1 8.400 3.500a5.250 5.250 0 0 0 8.100 8.100Z',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className={`icon icon-${name}`} width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 2.5 : 1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
