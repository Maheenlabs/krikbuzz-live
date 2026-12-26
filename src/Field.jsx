import React from 'react';

export default function Field(){
  return <svg className="field" viewBox="0 0 360 220" aria-hidden="true">
    <defs>
      <pattern id="grass" width="42" height="42" patternUnits="userSpaceOnUse">
        <rect width="42" height="42" fill="#117458"/>
        <rect width="21" height="42" fill="#168360"/>
      </pattern>
    </defs>
    <g transform="translate(189 118) rotate(23)">
      <ellipse rx="164" ry="119" fill="#0c533f" stroke="#389478" strokeWidth="2"/>
      <ellipse rx="152" ry="109" fill="url(#grass)" stroke="#a2deae" strokeWidth="2"/>
      <ellipse rx="87" ry="71" stroke="#c5efc9" strokeDasharray="4 5" fill="none"/>
      <rect x="-15" y="-47" width="30" height="94" rx="2" fill="#d8bf87"/>
      <path d="M-21 -35H21M-21 35H21M-15 -41H15M-15 41H15" stroke="white" strokeWidth="2"/>
      {[[0,-55],[37,-82],[-75,-42],[98,11],[-100,30],[10,84],[63,50]].map(([x,y])=>
        <circle key={y} cx={x} cy={y} r="4" fill="white" stroke="#0d493a"/>)}
      <path d="M0 35Q10 -66 104 -70" stroke="#f6e692" strokeWidth="2" fill="none"/>
      <circle cx="104" cy="-70" r="7" fill="#ffce55" stroke="white" strokeWidth="2"/>
    </g>
  </svg>;
}
