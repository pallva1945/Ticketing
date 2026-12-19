import React from 'react';

interface SeatMapProps {
  seasons: string[];
  opponents: string[];
}

export function SeatMap({ seasons, opponents }: SeatMapProps) {
  const season = seasons[0] === 'All' ? '26-27' : seasons[0] || '26-27';
  const params = new URLSearchParams({ season });
  if (opponents.length === 1 && opponents[0] && opponents[0] !== 'All') {
    params.set('gm', opponents[0]);
  }
  return (
    <iframe
      title="Seat map"
      src={`/seatmap/index.html?${params}`}
      className="block w-full h-[640px] lg:h-[780px] border-0 rounded-xl overflow-hidden bg-[#0b0c0f]"
    />
  );
}
