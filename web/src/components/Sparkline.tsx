interface Props {
  values: number[];
  color: string;
  fill?: string;
  width?: number;
  height?: number;
}

export function Sparkline({ values, color, fill, width = 96, height = 30 }: Props) {
  const data = values.length >= 2 ? values : values.length === 1 ? [values[0], values[0]] : [0, 0];
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = Math.max(max - min, 0.0001);
  const pad = 3;
  const stepX = (width - pad * 2) / (data.length - 1);
  const pts = data.map((v, i) => {
    const x = pad + i * stepX;
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${height} L${pts[0][0].toFixed(1)},${height} Z`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-[30px] w-14 sm:w-[84px] overflow-visible shrink-0" preserveAspectRatio="none" aria-hidden>
      {fill && <path d={area} fill={fill} />}
      <path d={line} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2} fill={color} />
    </svg>
  );
}
