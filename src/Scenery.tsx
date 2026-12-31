import { useId } from 'react'

// The welcome dialog and the day banner can both be on screen at once.
export function Landscape() {
  const id = useId()
  return (
    <svg className="landscape" viewBox="0 0 760 224" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--scene-sky, #c6e1dc)" />
          <stop offset=".66" stopColor="var(--scene-horizon, #fff0cc)" />
        </linearGradient>
        <linearGradient id={`${id}-water`} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#b3d4c8" />
          <stop offset="1" stopColor="#599e97" />
        </linearGradient>
        <linearGradient id={`${id}-mist`}>
          <stop stopColor="var(--scene-mist, #e6f1eb)" />
          <stop offset=".21" stopColor="var(--scene-mist, #e6f1eb)" stopOpacity=".95" />
          <stop offset=".57" stopColor="var(--scene-mist, #e6f1eb)" stopOpacity="0" />
        </linearGradient>
        <path id={`${id}-pine`} d="M0 0l-3 11 2-1-6 12 3-1-6 13h8v6h4v-6h8L4 21l3 1-6-12 2 1Z" />
      </defs>
      <path fill={`url(#${id}-sky)`} d="M0 0h760v224H0z" />
      <circle cx="488" cy="79" r="40" fill="#fff2c7" />
      <circle cx="488" cy="79" r="32" fill="#f6b567" />
      <path
        fill="#fff8df"
        opacity=".8"
        d="M414 61q13-6 19-4 11-12 26-2l28 6zM524 37l21-4q8-6 19-1l21 5zM230 89h173l-72-6-25-6z"
      />
      <path
        fill="#b3cbc1"
        d="M76 129l112-33 26 4 65-29 38 16 91 25 40-15 15 4 57-23 23 10 46-34 20 24 33-11 25 15 93-35v128H0z"
      />
      <path
        fill="#7faca7"
        d="M40 150l186-71 18 5 25-11 25 29 56-18 17-20 11-3 31 30 15-2 28 20 24 8 17 7 44-21 21 7 11-12 31-13 55-51 31 33 27 2 54 41v57H0z"
      />
      <path
        fill="#e0ebda"
        d="M325 92l42-28 11-3 31 30-19-10 4 10-17-18-8 6-4-2-19 8zM585 94l15-9 55-51 31 33 27 2 17 14-36-9-7 6-23-27-4 8-5-7-24 22 7-16z"
      />
      <path
        fill="#58918e"
        d="M627 86l28-52 5 27 4-8 23 27 7-6 19 5 47-33v108H511l42-17 34-8zM378 61l22 37 18 6 26 22 36 15-101-11-37-17 32-19z"
      />
      <path
        fill="#3f7977"
        d="M90 131l94-42 82 23 34-12 58 29 37-4 47 18 28 6 13 7H0zM760 84l-25 4-66 29-36 5-12 6-54 9-36 18h229z"
      />
      <path fill={`url(#${id}-water)`} d="M0 154h760v70H0z" />
      <path
        fill="#e0ead0"
        d="M397 156h226l-90 3 43 3-102 3 58-5zM444 174l69-5 22 1-73 5zm61 16 92-1-40-3zM336 190l97-5-48 6z"
      />
      <path
        fill="#ffebbb"
        d="M457 154h64l-22 3 22 3-61 2 23-4zM472 166l36-2-8 4zM452 179l56-4-24 5zM471 186l42-2-21 4zm-8 13 55-2-15-2z"
      />
      <path fill="#245c5b" d="M55 129q146-22 278 20l61 5 51 7-101 4-289-2zm705-20-30 6-80 19-91 24 201-3z" />
      <g fill="#245c5b">
        {Array.from({ length: 31 }, (_, i) => (
          <use
            key={i}
            href={`#${id}-pine`}
            transform={`translate(${596 + i * 6} ${150 - i * 1.36}) scale(${0.08 + (i % 7) * 0.026 + i * 0.005}) translate(0 -38)`}
          />
        ))}
      </g>
      <path
        fill="#14494b"
        d="M760 138l-63 17-42 24-48 11-51 14 127 3 77-7zM90 117l130 24 41 24 73 13 87 26 59 20H0z"
      />
      <g fill="#14494b">
        {[
          0.45, 0.67, 0.63, 0.52, 0.84, 1.12, 0.61, 1.42, 0.81, 1.04, 1.75, 1.06, 1.26, 1.91, 2.14, 1.35,
          1.93, 2.52, 2.23, 3.07,
        ].map((s, i) => (
          <use
            key={i}
            href={`#${id}-pine`}
            transform={`translate(${602 + i * 8.5} ${196 - i * 1.9}) scale(${s}) translate(0 -38)`}
          />
        ))}
      </g>
      <path fill="#0d393c" d="M760 164q-60 29-109 33l-43 21-76 6h228z" />
      <g fill="#0d393c">
        {[
          1.62, 1.03, 1.93, 0.9, 2.43, 1.94, 1.07, 1.4, 1.02, 0.75, 1.38, 0.86, 1.22, 0.93, 0.67, 0.72, 0.38,
        ].map((s, i) => (
          <use
            key={i}
            href={`#${id}-pine`}
            transform={`translate(${185 + i * 11} ${161 + i * 2.6}) scale(${s}) translate(0 -38)`}
          />
        ))}
      </g>
      <path
        fill="none"
        stroke="#224d4b"
        strokeLinecap="round"
        strokeWidth="1.6"
        d="M403 38q6 0 9 5 3-6 10-6m-33 12q5 0 7 4 2-5 7-5m15-23q5 0 7 4 2-5 7-5"
      />
      <path fill={`url(#${id}-mist)`} d="M0 0h760v224H0z" />
    </svg>
  )
}
export function Logo() {
  return (
    <svg width="42" height="42" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="dawn-sky" x2="0" y2="1">
          <stop stopColor="#146069" />
          <stop offset=".52" stopColor="#65b6a5" />
          <stop offset="1" stopColor="#fae5b3" />
        </linearGradient>
        <linearGradient id="dawn-sun" x2="0" y2="1">
          <stop stopColor="#fff8ce" />
          <stop offset="1" stopColor="#ffb75e" />
        </linearGradient>
        <linearGradient id="dawn-lake" x2="0" y2="1">
          <stop stopColor="#0f706c" />
          <stop offset="1" stopColor="#093e49" />
        </linearGradient>
        <radialGradient id="dawn-glow" gradientUnits="userSpaceOnUse" cx="32" cy="31" r="24">
          <stop stopColor="#ffce74" stopOpacity=".52" />
          <stop offset="1" stopColor="#ffc66d" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id="dawn-ripples"
          gradientUnits="userSpaceOnUse"
          x1="32"
          x2="64"
          spreadMethod="reflect"
        >
          <stop stopColor="#fff6bf" />
          <stop offset=".22" stopColor="#ffd28b" />
          <stop offset=".54" stopColor="#96d9bb" stopOpacity=".5" />
          <stop offset="1" stopColor="#83dbc4" stopOpacity=".59" />
        </linearGradient>
        <path id="dawn-waterline" d="M0 27c13 0 17 5 32 5s21-7 32-7v39H0z" />
        <clipPath id="dawn-frame">
          <rect x="1" y="1" width="62" height="62" rx="16" />
        </clipPath>
      </defs>
      <g clipPath="url(#dawn-frame)">
        <path fill="url(#dawn-sky)" d="M0 0h64v34H0z" />
        <circle fill="#fff4be" opacity=".28" cx="32" cy="30" r="18" />
        <path fill="url(#dawn-sun)" d="M17.5 34v-4a14.5 14.5 0 1 1 29 0v4z" />
        <path fill="#277f79" d="M0 20c10 1 16 10 28 13H0zm64 1c-9 0-17 10-27 12h27z" />
        <use href="#dawn-waterline" fill="url(#dawn-lake)" />
        <use href="#dawn-waterline" fill="url(#dawn-glow)" />
        <g fill="url(#dawn-ripples)">
          <path d="M0 33C12 30 18 37 29 35S44 32 53 34C44 33 37 37 30 38C20 40 10 33 0 37Z" />
          <path d="M64 37C48 34 39 48 12 40C35 53 48 38 64 42Z" />
          <path d="M4 48C17 42 26 55 47 47C31 60 18 46 4 48Z" />
        </g>
      </g>
      <rect
        x="1.75"
        y="1.75"
        width="60.5"
        height="60.5"
        rx="15.25"
        fill="none"
        stroke="#c1f0d9"
        strokeOpacity=".5"
        strokeWidth="1.5"
      />
    </svg>
  )
}
