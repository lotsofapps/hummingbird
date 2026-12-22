export function ArchitectureDiagram() {
  return (
    <svg
      viewBox="0 0 900 460"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="How the buyer, Hummingbird, the creator service and the checkout page connect"
    >
      <Part1 />
      <Part6 />
      <Part7 />
    </svg>
  );
}

export function PurchaseSequenceDiagram() {
  return (
    <svg
      viewBox="0 0 920 980"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Sequence of a card purchase, from the buy link to metered use"
    >
      <Part8 />
      <Part10 />
      <Part11 />
      <Part12 />
      <Part15 />
      <Part16 />
    </svg>
  );
}

export function UsageHoldDiagram() {
  return (
    <svg
      viewBox="0 0 560 430"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="A usage hold is placed, then settled or released"
    >
      <Part17 />
      <Part18 />
      <Part19 />
      <Part20 />
    </svg>
  );
}

export function ClaimPathsDiagram() {
  return (
    <svg
      viewBox="0 0 900 250"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="A card sale and a Direct sale both become an entitlement, then the creator service"
    >
      <Part21 />
      <Part22 />
      <Part23 />
      <Part24 />
      <Part25 />
      <Part26 />
      <Part27 />
    </svg>
  );
}

export function OffPlatformDiagram() {
  return (
    <svg
      viewBox="0 0 900 430"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="A Direct sale becomes a ticket link or a claim code, then an entitlement"
    >
      <Part28 />
      <Part29 />
      <Part30 />
      <Part31 />
      <Part32 />
      <Part33 />
      <Part34 />
    </svg>
  );
}

export function RecoveryDiagram() {
  return (
    <svg
      viewBox="0 0 900 250"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Recovery: email, six-digit code, orders, then the purchase page"
    >
      <Part35 />
      <Part41 />
      <Part42 />
    </svg>
  );
}

function Part1() {
  return (
    <>
      <defs>
        <marker
          id="arr"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0 0 L8 4 L0 8 Z" fill="#191a1b" />
        </marker>
      </defs>
    </>
  );
}

function Part2() {
  return (
    <>
      <rect
        x="24"
        y="28"
        width="188"
        height="96"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="40"
        y="52"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.6"
        fill="#635c4e"
      >
        NO ACCOUNT
      </text>
      <text
        x="40"
        y="84"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="30"
        fill="#191a1b"
      >
        BUYER
      </text>
      <text
        x="40"
        y="106"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Opens the link, pays, redeems
      </text>
    </>
  );
}

function Part3() {
  return (
    <>
      <rect x="356" y="28" width="196" height="96" fill="#1b1d1e" />
      <rect x="356" y="28" width="196" height="4" fill="#f26b21" />
      <text
        x="372"
        y="54"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.6"
        fill="rgba(233,225,205,.68)"
      >
        KEEPS THE BOOKS
      </text>
      <text
        x="372"
        y="86"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="28"
        fill="#e9e1cd"
      >
        HUMMINGBIRD
      </text>
      <text
        x="372"
        y="106"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="rgba(233,225,205,.8)"
      >
        Sale, claim, budget ledger
      </text>
    </>
  );
}

function Part4() {
  return (
    <>
      <rect
        x="688"
        y="28"
        width="188"
        height="96"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="704"
        y="52"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.6"
        fill="#635c4e"
      >
        RUNS THE MODEL
      </text>
      <text
        x="704"
        y="84"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="24"
        fill="#191a1b"
      >
        CREATOR SERVICE
      </text>
      <text
        x="704"
        y="106"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Answers availability, does the work
      </text>
    </>
  );
}

function Part5() {
  return (
    <>
      <rect
        x="24"
        y="320"
        width="188"
        height="96"
        fill="#ded3b8"
        stroke="#191a1b"
      />
      <text
        x="40"
        y="344"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.6"
        fill="#635c4e"
      >
        TAKES THE CARD
      </text>
      <text
        x="40"
        y="374"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="22"
        fill="#191a1b"
      >
        CHECKOUT PAGE
      </text>
      <text
        x="40"
        y="396"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Webhook goes to the creator
      </text>
    </>
  );
}

function Part6() {
  return (
    <>
      <g>
        <Part2 />
        <Part3 />
        <Part4 />
        <Part5 />
      </g>
    </>
  );
}

function Part7() {
  return (
    <>
      <g stroke="#191a1b" strokeWidth="1.5" fill="none" markerEnd="url(#arr)">
        <line x1="212" y1="62" x2="350" y2="62" />
        <line x1="552" y1="62" x2="682" y2="62" />
        <line x1="688" y1="98" x2="558" y2="98" />
        <line x1="118" y1="124" x2="118" y2="314" />
        <path d="M212 368 H782 V130" />
        <path d="M118 124 C 250 210, 560 250, 700 130" />
      </g>
      <g fontFamily="IBM Plex Mono, monospace" fontSize="12" fill="#191a1b">
        <text x="246" y="52">
          buy link
        </text>
        <text x="576" y="52">
          availability
        </text>
        <text x="568" y="116">
          paid notice,
        </text>
        <text x="568" y="132">
          usage
        </text>
        <text x="130" y="226">
          pays
        </text>
        <text x="400" y="360">
          signed webhook
        </text>
        <text x="300" y="236">
          use link
        </text>
      </g>
    </>
  );
}

function Part8() {
  return (
    <>
      <defs>
        <marker
          id="a2"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0 0 L8 4 L0 8 Z" fill="#191a1b" />
        </marker>
      </defs>
    </>
  );
}

function Part9() {
  return (
    <>
      <rect
        x="70"
        y="18"
        width="160"
        height="46"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text x="150" y="48" textAnchor="middle">
        BUYER
      </text>
      <rect x="300" y="18" width="170" height="46" fill="#1b1d1e" />
      <rect x="300" y="18" width="170" height="4" fill="#f26b21" />
      <text x="385" y="48" textAnchor="middle" fill="#e9e1cd">
        HUMMINGBIRD
      </text>
      <rect
        x="540"
        y="18"
        width="180"
        height="46"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text x="630" y="48" textAnchor="middle">
        CREATOR SERVICE
      </text>
      <rect
        x="760"
        y="18"
        width="140"
        height="46"
        fill="#ded3b8"
        stroke="#191a1b"
      />
      <text x="830" y="47" textAnchor="middle" fontSize="18">
        CHECKOUT
      </text>
    </>
  );
}

function Part10() {
  return (
    <>
      <g
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="22"
      >
        <Part9 />
      </g>
    </>
  );
}

function Part11() {
  return (
    <>
      <g stroke="#191a1b" strokeWidth="1" opacity=".45">
        <line x1="150" y1="64" x2="150" y2="950" />
        <line x1="385" y1="64" x2="385" y2="950" />
        <line x1="630" y1="64" x2="630" y2="950" />
        <line x1="830" y1="64" x2="830" y2="950" />
      </g>
      {/* phase labels */}
      <g
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.4"
        fill="#635c4e"
      >
        <text x="16" y="108">
          BUY
        </text>
        <text x="16" y="330">
          PAY
        </text>
        <text x="16" y="560">
          CLAIM
        </text>
        <text x="16" y="790">
          USE
        </text>
      </g>
      <g stroke="rgba(25,26,27,.18)" strokeWidth="1">
        <line x1="16" y1="300" x2="904" y2="300" />
        <line x1="16" y1="530" x2="904" y2="530" />
        <line x1="16" y1="760" x2="904" y2="760" />
      </g>
    </>
  );
}

function Part12() {
  return (
    <>
      <g stroke="#191a1b" strokeWidth="1.5" fill="none" markerEnd="url(#a2)">
        <line x1="150" y1="128" x2="378" y2="128" />
        <line x1="385" y1="178" x2="622" y2="178" />
        <line x1="150" y1="228" x2="378" y2="228" />
        <line x1="385" y1="274" x2="158" y2="274" />

        <line x1="150" y1="368" x2="822" y2="368" />
        <line x1="830" y1="424" x2="638" y2="424" />
        <line x1="630" y1="480" x2="393" y2="480" />

        <line x1="385" y1="646" x2="158" y2="646" />
        <line x1="150" y1="706" x2="378" y2="706" />
        <line x1="385" y1="746" x2="158" y2="746" />

        <line x1="150" y1="828" x2="622" y2="828" />
        <line x1="630" y1="882" x2="393" y2="882" />
      </g>
    </>
  );
}

function Part13() {
  return (
    <>
      <text x="168" y="120">
        {'1  Opens /buy/<link_id>'}
      </text>
      <text x="400" y="170">
        2 Checks availability
      </text>
      <text x="168" y="220">
        3 Starts checkout
      </text>
      <text x="176" y="266">
        4 Sends the buyer to checkout
      </text>
      <text x="250" y="360">
        5 Pays on checkout
      </text>
      <text x="648" y="416">
        6 Signed webhook
      </text>
      <text x="410" y="472">
        7 Paid notice, with amount and currency
      </text>
      <text x="385" y="582">
        8 Issues the claim code at once
      </text>
      <text x="176" y="638">
        9 Claim code, on /purchase
      </text>
      <text x="168" y="698">
        10 Redeems the claim
      </text>
      <text x="176" y="738">
        11 Access secret, expiry, use link
      </text>
    </>
  );
}

function Part14() {
  return (
    <>
      <text x="200" y="820">
        12 Opens the use link
      </text>
      <text x="410" y="874">
        13 Hold a block, then settle or release
      </text>
    </>
  );
}

function Part15() {
  return (
    <>
      <g fontFamily="Barlow, sans-serif" fontSize="14" fill="#191a1b">
        <Part13 />
        <Part14 />
      </g>
    </>
  );
}

function Part16() {
  return <>{/* claim moment */}</>;
}

function Part17() {
  return (
    <>
      <defs>
        <marker
          id="a3"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0 0 L8 4 L0 8 Z" fill="#191a1b" />
        </marker>
      </defs>
      <rect x="150" y="24" width="250" height="78" fill="#1b1d1e" />
      <rect x="150" y="24" width="250" height="4" fill="#f26b21" />
      <text
        x="170"
        y="52"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="rgba(233,225,205,.68)"
      >
        BUDGET LEDGER
      </text>
      <text
        x="170"
        y="82"
        fontFamily="Anton, sans-serif"
        fontSize="32"
        fill="#e9e1cd"
      >
        REMAINING
      </text>
    </>
  );
}

function Part18() {
  return (
    <>
      <line
        x1="275"
        y1="102"
        x2="275"
        y2="156"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#a3)"
      />
      <text x="288" y="136" fontFamily="Barlow, sans-serif" fontSize="14">
        Hold reserves a block of units
      </text>
      <rect
        x="150"
        y="160"
        width="250"
        height="78"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="170"
        y="188"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        HOLD · ttl_seconds (default 300)
      </text>
    </>
  );
}

function Part19() {
  return (
    <>
      <text
        x="170"
        y="218"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="28"
      >
        RESERVED, NOT SPENT
      </text>
      <path
        d="M210 238 V286 H120 V330"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#a3)"
      />
      <path
        d="M340 238 V286 H430 V330"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#a3)"
      />
      <rect x="28" y="334" width="200" height="72" fill="#f26b21" />
      <text
        x="44"
        y="362"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
      >
        WORK RAN
      </text>
    </>
  );
}

function Part20() {
  return (
    <>
      <text
        x="44"
        y="390"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="28"
      >
        SETTLE
      </text>
      <rect
        x="332"
        y="334"
        width="200"
        height="72"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="348"
        y="362"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        WORK DID NOT START
      </text>
      <text
        x="348"
        y="390"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="28"
      >
        RELEASE
      </text>
    </>
  );
}

function Part21() {
  return (
    <>
      <defs>
        <marker
          id="a4"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0 0 L8 4 L0 8 Z" fill="#191a1b" />
        </marker>
      </defs>
      <rect
        x="16"
        y="18"
        width="250"
        height="96"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="32"
        y="42"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        CARD SALE
      </text>
    </>
  );
}

function Part22() {
  return (
    <>
      <text
        x="32"
        y="70"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="26"
      >
        BUY LINK
      </text>
      <text
        x="32"
        y="94"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Pays on checkout. Claim code
      </text>
      <text
        x="32"
        y="110"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        after the paid notice.
      </text>
      <rect
        x="16"
        y="136"
        width="250"
        height="96"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
    </>
  );
}

function Part23() {
  return (
    <>
      <text
        x="32"
        y="160"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        DIRECT SALE
      </text>
      <text
        x="32"
        y="188"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="26"
      >
        TICKET OR CODE
      </text>
      <text
        x="32"
        y="212"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Creator records the sale and
      </text>
      <text
        x="32"
        y="228"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        gives a ticket link or a code.
      </text>
    </>
  );
}

function Part24() {
  return (
    <>
      <path
        d="M266 66 H318 V184 H266"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
      />
      <line
        x1="318"
        y1="125"
        x2="392"
        y2="125"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#a4)"
      />
      <text
        x="326"
        y="116"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        fill="#191a1b"
      >
        redeem
      </text>
      <rect x="400" y="62" width="230" height="126" fill="#1b1d1e" />
      <rect x="400" y="62" width="230" height="4" fill="#f26b21" />
      <text
        x="416"
        y="90"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="rgba(233,225,205,.68)"
      >
        REDEEM
      </text>
    </>
  );
}

function Part25() {
  return (
    <>
      <text
        x="416"
        y="120"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="28"
        fill="#e9e1cd"
      >
        ENTITLEMENT
      </text>
      <text
        x="416"
        y="146"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="rgba(233,225,205,.82)"
      >
        Quota, validity, access secret.
      </text>
      <text
        x="416"
        y="164"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="rgba(233,225,205,.82)"
      >
        Use link if the item names
      </text>
      <text
        x="416"
        y="182"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="rgba(233,225,205,.82)"
      >
        a service URL.
      </text>
    </>
  );
}

function Part26() {
  return (
    <>
      <line
        x1="630"
        y1="125"
        x2="678"
        y2="125"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#a4)"
      />
      <rect
        x="686"
        y="62"
        width="198"
        height="126"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="702"
        y="90"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        USE
      </text>
      <text
        x="702"
        y="120"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="24"
      >
        CREATOR SERVICE
      </text>
    </>
  );
}

function Part27() {
  return (
    <>
      <text
        x="702"
        y="146"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        The use link opens the
      </text>
      <text
        x="702"
        y="164"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        creator’s service. Usage
      </text>
      <text
        x="702"
        y="182"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        is checked on the ledger.
      </text>
    </>
  );
}

function Part28() {
  return (
    <>
      <defs>
        <marker
          id="ao"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0 0 L8 4 L0 8 Z" fill="#191a1b" />
        </marker>
      </defs>
      <rect x="20" y="150" width="200" height="110" fill="#1b1d1e" />
      <rect x="20" y="150" width="200" height="4" fill="#f26b21" />
      <text
        x="36"
        y="178"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="rgba(233,225,205,.68)"
      >
        CREATOR RECORDS IT
      </text>
      <text
        x="36"
        y="210"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="26"
        fill="#e9e1cd"
      >
        DIRECT SALE
      </text>
    </>
  );
}

function Part29() {
  return (
    <>
      <text
        x="36"
        y="234"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="rgba(233,225,205,.82)"
      >
        One unit issued.
      </text>
      <path
        d="M220 186 H268 V78 H330"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#ao)"
      />
      <path
        d="M220 224 H268 V196 H330"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#ao)"
      />
      <path
        d="M220 246 H268 V330 H330"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#ao)"
      />
    </>
  );
}

function Part30() {
  return (
    <>
      <rect
        x="338"
        y="28"
        width="230"
        height="96"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="354"
        y="52"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        TICKET LINK · 30 DAYS
      </text>
      <text
        x="354"
        y="80"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="24"
      >
        BUYER CHOOSES
      </text>
      <text
        x="354"
        y="104"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Access secret, or a claim code.
      </text>
    </>
  );
}

function Part31() {
  return (
    <>
      <rect
        x="338"
        y="150"
        width="230"
        height="96"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="354"
        y="174"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        CLAIM CODE
      </text>
      <text
        x="354"
        y="202"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="24"
      >
        SENT TO THE BUYER
      </text>
      <text
        x="354"
        y="226"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Redeemed on /redeem.
      </text>
    </>
  );
}

function Part32() {
  return (
    <>
      <rect
        x="338"
        y="286"
        width="230"
        height="96"
        fill="#ded3b8"
        stroke="#191a1b"
      />
      <text
        x="354"
        y="310"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        INTEGRATION LINK
      </text>
      <text
        x="354"
        y="338"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="24"
      >
        ONE ITEM, NO KEY
      </text>
      <text
        x="354"
        y="362"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        An outside system gets a code.
      </text>
    </>
  );
}

function Part33() {
  return (
    <>
      <path
        d="M568 76 H620 V196 H668"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
      />
      <path d="M568 198 H668" fill="none" stroke="#191a1b" strokeWidth="1.5" />
      <path
        d="M568 334 H620 V196"
        fill="none"
        stroke="#191a1b"
        strokeWidth="1.5"
      />
      <line
        x1="668"
        y1="196"
        x2="700"
        y2="196"
        stroke="#191a1b"
        strokeWidth="1.5"
        markerEnd="url(#ao)"
      />
      <rect
        x="708"
        y="142"
        width="172"
        height="110"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
    </>
  );
}

function Part34() {
  return (
    <>
      <text
        x="724"
        y="170"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.5"
        fill="#635c4e"
      >
        REDEEM
      </text>
      <text
        x="724"
        y="202"
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="700"
        fontSize="24"
      >
        ENTITLEMENT
      </text>
      <text
        x="724"
        y="226"
        fontFamily="Barlow, sans-serif"
        fontSize="13"
        fill="#3d3a33"
      >
        Same as a card sale.
      </text>
    </>
  );
}

function Part35() {
  return (
    <>
      <defs>
        <marker
          id="ar"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0 0 L8 4 L0 8 Z" fill="#191a1b" />
        </marker>
      </defs>
    </>
  );
}

function Part36() {
  return (
    <>
      <rect
        x="16"
        y="48"
        width="180"
        height="140"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="32"
        y="78"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.4"
        fill="#635c4e"
      >
        1 · /recover
      </text>
      <text x="32" y="112" fontSize="26">
        EMAIL
      </text>
      <text
        x="32"
        y="140"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="#3d3a33"
      >
        The answer is always
      </text>
    </>
  );
}

function Part37() {
  return (
    <>
      <text
        x="32"
        y="158"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="#3d3a33"
      >
        received, match or not.
      </text>
      <rect
        x="246"
        y="48"
        width="180"
        height="140"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
      <text
        x="262"
        y="78"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.4"
        fill="#635c4e"
      >
        2 · IF IT MATCHES
      </text>
      <text x="262" y="112" fontSize="26">
        SIX-DIGIT CODE
      </text>
    </>
  );
}

function Part38() {
  return (
    <>
      <text
        x="262"
        y="140"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="#3d3a33"
      >
        15 minutes, once,
      </text>
      <text
        x="262"
        y="158"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="#3d3a33"
      >
        five attempts.
      </text>
      <rect
        x="476"
        y="48"
        width="180"
        height="140"
        fill="#e9e1cd"
        stroke="#191a1b"
      />
    </>
  );
}

function Part39() {
  return (
    <>
      <text
        x="492"
        y="78"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.4"
        fill="#635c4e"
      >
        3 · SESSION 10 MIN
      </text>
      <text x="492" y="112" fontSize="26">
        ORDERS
      </text>
      <text
        x="492"
        y="140"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="#3d3a33"
      >
        Only orders that still
      </text>
      <text
        x="492"
        y="158"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="#3d3a33"
      >
        have access to recover.
      </text>
      <rect x="706" y="48" width="178" height="140" fill="#1b1d1e" />
      <rect x="706" y="48" width="178" height="4" fill="#f26b21" />
    </>
  );
}

function Part40() {
  return (
    <>
      <text
        x="722"
        y="78"
        fontFamily="IBM Plex Mono, monospace"
        fontSize="11"
        letterSpacing="1.4"
        fill="rgba(233,225,205,.68)"
      >
        4 · COOKIE SET
      </text>
      <text x="722" y="112" fontSize="26" fill="#e9e1cd">
        /purchase
      </text>
      <text
        x="722"
        y="140"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="rgba(233,225,205,.82)"
      >
        Status, claim code,
      </text>
      <text
        x="722"
        y="158"
        fontFamily="Barlow, sans-serif"
        fontWeight="400"
        fontSize="13"
        fill="rgba(233,225,205,.82)"
      >
        or the use link.
      </text>
    </>
  );
}

function Part41() {
  return (
    <>
      <g fontFamily="Barlow Condensed, sans-serif" fontWeight="700">
        <Part36 />
        <Part37 />
        <Part38 />
        <Part39 />
        <Part40 />
      </g>
    </>
  );
}

function Part42() {
  return (
    <>
      <g stroke="#191a1b" strokeWidth="1.5" markerEnd="url(#ar)">
        <line x1="196" y1="118" x2="240" y2="118" />
        <line x1="426" y1="118" x2="470" y2="118" />
        <line x1="656" y1="118" x2="700" y2="118" />
      </g>
    </>
  );
}
