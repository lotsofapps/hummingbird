import appIcon from '../app-icon.svg';
import {
  ArchitectureDiagram,
  ClaimPathsDiagram,
  OffPlatformDiagram,
  PurchaseSequenceDiagram,
  RecoveryDiagram,
  UsageHoldDiagram,
} from './GuideDiagrams';

/** The public human guide page. It reads no session and calls no API. */
export function GuidePage() {
  return (
    <div className="guide-human">
      <section className="frame">
        <header className="top">
          <img className="bird" src={appIcon} alt="" />
          <div>
            <div className="brand">Hummingbird</div>
            <span className="sub">Guide · public</span>
          </div>
          <div className="sp" />
          <a href="/guide.md">Markdown</a>
          <a href="/llms.txt">llms.txt</a>
          <a href="/">Console</a>
        </header>
        <div className="band">
          <h1>Guide</h1>
        </div>
        <div className="layout">
          <nav className="toc" aria-label="Guide contents">
            <h2>Start</h2>
            <a className="on" href="#start">
              How it fits together
            </a>
            <h2>Paths</h2>
            <a href="#setup">Set up an offer</a>
            <a href="#buy">A buyer gets access</a>
            <a href="#use">Meter usage</a>
            <a href="#off">Direct sale</a>
            <a href="#rec">Recover a purchase</a>
            <h2>Reference</h2>
            <a href="#keys">Keys and secrets</a>
            <a href="#end">Endpoints</a>
            <a href="#err">Errors</a>
          </nav>
          <main className="doc">
            <section className="chapter" id="start">
              <p className="kicker">
                For a person setting up or connecting a service
              </p>
              <p className="lead">
                A creator sells prepaid access to their own AI service. The
                buyer pays, redeems a claim, and uses that service.{' '}
                <b>Hummingbird keeps the books.</b> It does not run the model,
                and a browser redirect is never proof of payment.
              </p>

              <div className="paths">
                <div className="path">
                  <div className="n">1</div>
                  <h3>Set up an offer</h3>
                  <p>Project, service endpoint, plan, price, then publish.</p>
                </div>
                <div className="path">
                  <div className="n">2</div>
                  <h3>A buyer gets access</h3>
                  <p>Buy link, payment, claim code, then the use link.</p>
                </div>
                <div className="path">
                  <div className="n">3</div>
                  <h3>Meter usage</h3>
                  <p>Hold a block of units, then settle it or release it.</p>
                </div>
              </div>

              <h2 className="sec">How it fits together</h2>
              <p className="note">
                Four parties. The buyer never gets a Hummingbird account. The
                payment provider talks to the creator’s service, not to
                Hummingbird.
              </p>
              <div className="figure">
                <ArchitectureDiagram />
              </div>
              <p className="caption">
                <span>Solid lines are who talks to whom.</span>
                <span>The ledger stays inside Hummingbird.</span>
              </p>

              <h2 className="sec" style={{ marginTop: 32 }}>
                Set up an offer
              </h2>
              <p className="note">
                A new project starts in sandbox. It can be set up and tested,
                but it cannot sell until you Go live.
              </p>
              <div className="track">
                <div className="st">
                  <div className="num">1</div>
                  <h3>Sign in</h3>
                  <p>Get a server key. It is shown once.</p>
                </div>
                <div className="st">
                  <div className="num">2</div>
                  <h3>Project</h3>
                  <p>Starts in sandbox.</p>
                  <span className="mark">Sandbox</span>
                </div>
                <div className="st">
                  <div className="num">3</div>
                  <h3>Endpoint</h3>
                  <p>Connect the service and test it.</p>
                </div>
                <div className="st">
                  <div className="num">4</div>
                  <h3>Plan and offer</h3>
                  <p>Price, quota, validity, buy link.</p>
                </div>
                <div className="st">
                  <div className="num">5</div>
                  <h3>Provider price</h3>
                  <p>Record the price from the provider.</p>
                </div>
                <div className="st">
                  <div className="num">6</div>
                  <h3>Publish</h3>
                  <p>The item gets its buy link.</p>
                </div>
                <div className="st">
                  <div className="num">7</div>
                  <h3>Go live</h3>
                  <p>
                    An active plan with live-service capacity moves the project
                    to live.
                  </p>
                  <span className="mark">Live</span>
                </div>
              </div>
            </section>

            <section className="chapter" id="setup">
              <p className="kicker">
                Path 1 · from an empty account to a live offer
              </p>
              <h2 className="sec">Set up an offer</h2>
              <p className="note">
                Each step leaves one value the next step needs. A sandbox
                project can be set up and tested, but it never sells.
              </p>
              <div className="steps">
                <div className="srow">
                  <div className="num">1</div>
                  <h3>Sign in</h3>
                  <p>
                    An operator provisions the creator. Sign-in is OIDC or
                    GitHub, and the email must be verified. Issue a server key
                    in the console. It is shown once.
                  </p>
                  <div className="next">Next: server key</div>
                </div>
                <div className="srow">
                  <div className="num">2</div>
                  <h3>Project</h3>
                  <p>
                    Create a project. It starts in sandbox. The Free plan covers
                    one sandbox project; Starter, Builder and Studio add live
                    services and sandbox projects.
                  </p>
                  <div className="next">Next: project id</div>
                </div>
                <div className="srow">
                  <div className="num">3</div>
                  <h3>Endpoint</h3>
                  <p>
                    Connect the HTTPS service endpoint and test it. Generate its
                    endpoint secret and copy it once. The platform calls this
                    endpoint to check offer availability.
                  </p>
                  <div className="next">Next: connection id</div>
                </div>
                <div className="srow">
                  <div className="num">4</div>
                  <h3>Plan and offer</h3>
                  <p>
                    A plan version holds price, currency, quota, validity, and
                    the cost of each operation. The item names that version, the
                    connection, and a service from the project's service list.
                  </p>
                  <div className="next">Next: item id, link id</div>
                </div>
                <div className="srow">
                  <div className="num">5</div>
                  <h3>Provider price</h3>
                  <p>
                    Record the price id from the provider account on the current
                    plan version. A Direct sale does not need this.
                  </p>
                  <div className="next">Next: acknowledged price</div>
                </div>
                <div className="srow">
                  <div className="num">6</div>
                  <h3>Publish</h3>
                  <p>
                    Publishing uses the display metadata saved on the offer. The
                    public buy link is {'/buy/<link_id>'}. A sandbox item stays
                    unavailable to buyers.
                  </p>
                  <div className="next">Next: buy link</div>
                </div>
                <div className="srow">
                  <div className="num">7</div>
                  <h3>Go live</h3>
                  <p>
                    Choose a plan. After the platform subscription payment is
                    verified, Go live when the project has enough live-service
                    capacity.
                  </p>
                  <div className="next">Next: a live offer</div>
                </div>
              </div>
              <h2
                className="sec"
                id="your-service-endpoint-contract"
                style={{ marginTop: 32 }}
              >
                What your endpoint answers
              </h2>
              <p className="note">
                The platform calls your service with the endpoint secret saved
                on the connection, sent as Authorization: Bearer. It is not your
                server key. The deadline is 5 seconds, and the response cap is
                16 KiB.
              </p>
              <div className="calls">
                <div className="call">
                  <span className="small">Availability</span>
                  <h3>POST /v1/availability</h3>
                  <p>
                    Answers whether a product reference can be bought now. The
                    save-time probe sends product_ref probe. A non-2xx answer,
                    invalid body, or timeout shows the offer as unavailable.
                  </p>
                </div>
              </div>
            </section>

            <section className="chapter" id="buy">
              <p className="kicker">Path 2 · card sale</p>
              <h2 className="sec">A buyer gets access</h2>
              <p className="note">
                Read down. Each line is one handoff, and the label is what
                moves. The calls stay in the reference under this diagram.
              </p>
              <div className="figure">
                <PurchaseSequenceDiagram />
              </div>
              <p className="caption">
                <span>
                  The claim is issued when a valid paid notice arrives inside
                  the 30-minute payment window.
                </span>
                <span>Validity starts at redemption.</span>
              </p>
            </section>

            <section className="chapter" id="use">
              <p className="kicker">Path 3 · after the buyer has access</p>
              <h2 className="sec">Meter usage</h2>
              <p className="note">
                The creator’s service reads <span className="mono">hb_use</span>{' '}
                from the use link and asks Hummingbird before it does the work.
                A timeout, or any answer other than allowed, is a refusal.
              </p>

              <div className="holds">
                <div className="figure">
                  <UsageHoldDiagram />
                </div>
                <div className="side">
                  <div className="hd">
                    <p className="small">What each answer does</p>
                    <strong>The hold</strong>
                  </div>
                  <ol>
                    <li>
                      <b>Hold</b> checks the budget and reserves a block of
                      units in one step. It returns a hold.
                    </li>
                    <li>
                      <b>Settle</b> spends the units the work used. The rest of
                      the block returns to the balance.
                    </li>
                    <li>
                      <b>Release</b> returns the block when the work did not
                      start. Unused units also return when the hold expires.
                    </li>
                    <li>
                      <b>Denied</b> can still be a normal answer, with the
                      remaining budget and no hold. Refuse the work.
                    </li>
                  </ol>
                </div>
              </div>

              <h2 className="sec" style={{ marginTop: 36 }}>
                Two ways a claim arrives
              </h2>
              <p className="note">
                A card sale and a Direct sale meet at redemption. After that,
                usage is the same.
              </p>
              <div className="figure" style={{ marginTop: 8 }}>
                <ClaimPathsDiagram />
              </div>
            </section>

            <section className="chapter" id="off">
              <p className="kicker">
                Path 4 · paid outside the provider checkout
              </p>
              <h2 className="sec">Direct sale</h2>
              <p className="note">
                Use this when the buyer paid by bank transfer, chat, invoice, or
                cash. Hummingbird does not see that money and does not verify a
                provider. The creator records the sale. It makes no creator
                reservation call, and it joins the same claim and ledger.
              </p>
              <div className="figure">
                <OffPlatformDiagram />
              </div>
              <p className="caption">
                <span>
                  The ticket link is shown once. Either choice spends it once.
                </span>
                <span>Orders show source direct_sale.</span>
              </p>
              <div className="calls" style={{ marginTop: 22 }}>
                <div className="call">
                  <span className="small">Send a link</span>
                  <h3>Ticket link</h3>
                  <p>
                    Send one link. The buyer chooses an access secret or a claim
                    code. The link lasts 30 days.
                  </p>
                </div>
                <div className="call">
                  <span className="small">Send a code</span>
                  <h3>Claim code</h3>
                  <p>
                    Send one code, in a chat or an invoice. The buyer redeems it
                    on /redeem. The console button Issue claim code uses this
                    route.
                  </p>
                </div>
                <div className="call">
                  <span className="small">Let a system record sales</span>
                  <h3>Integration link</h3>
                  <p>
                    Scoped to one item. It is not a creator API key, it is shown
                    once, and revoking it stops that system.
                  </p>
                </div>
              </div>
            </section>

            <section className="chapter" id="rec">
              <p className="kicker">Path 5 · the purchase cookie is gone</p>
              <h2 className="sec">Recover a purchase</h2>
              <p className="note">
                Buyers have no account. If the purchase cookie is gone, a buyer
                can recover a paid, unredeemed purchase at /recover, using the
                email given at checkout. That email is optional, and it is
                deleted no later than 30 days after checkout.
              </p>
              <div className="figure">
                <RecoveryDiagram />
              </div>
              <p className="caption">
                <span>
                  After the 30-day email window, support can issue a fresh
                  purchase handle if the claim is unredeemed.
                </span>
              </p>
            </section>

            <section className="chapter" id="keys">
              <p className="kicker">Reference</p>
              <h2 className="sec">Keys and secrets</h2>
              <p className="note">
                Each caller has one credential. A project id only selects among
                that creator’s projects. It is not proof of who the caller is.
              </p>
              <table className="ref">
                <thead>
                  <tr>
                    <th>Caller</th>
                    <th>Credential</th>
                    <th>Used for</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="k">Creator service</td>
                    <td>Server key, as Bearer</td>
                    <td>
                      Creator routes except key management, and the Usage API.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Platform calling creator service</td>
                    <td>Endpoint secret, as Bearer</td>
                    <td>
                      Your endpoint checks it on every call from Hummingbird.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Signed-in creator</td>
                    <td>Session cookie</td>
                    <td>
                      Creator routes, including issuing and revoking keys.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Buyer</td>
                    <td>None, or the purchase cookie, handle, or ticket</td>
                    <td>
                      Offer, checkout, purchase status, claim, ticket, recovery.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Operator</td>
                    <td>Operator token</td>
                    <td>Operator routes only.</td>
                  </tr>
                  <tr>
                    <td className="k">Payment provider</td>
                    <td>Signed webhook, to the creator service</td>
                    <td>
                      The creator verifies it, then sends the paid notice.
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="note" style={{ marginTop: 18 }}>
                The server key and the endpoint secret are separate values. Your
                service sends the server key to Hummingbird. Hummingbird sends
                the endpoint secret when it calls your endpoint, and your
                service checks it. Each endpoint has one endpoint secret,
                generated by Hummingbird and shown once. Regenerating it
                replaces the stored secret at once. A key is shown once.
                Revoking it stops the next call, with no grace period. Key
                routes accept only the session cookie, so a leaked API key
                cannot mint or revoke keys.
              </p>
              <h2 className="sec" style={{ marginTop: 28 }}>
                Never log or expose
              </h2>
              <ul className="never">
                <li>Server keys and endpoint secrets</li>
                <li>Access secrets</li>
                <li>Use links and their hb_use code</li>
                <li>Claim codes</li>
                <li>Purchase handles and the purchase cookie</li>
                <li>Ticket links and tokens</li>
                <li>Integration links and tokens</li>
                <li>Recovery sessions and codes</li>
                <li>Checkout keys</li>
                <li>Provider webhook secrets and payloads</li>
                <li>Buyer or recovery email</li>
                <li>Authorization and cookie headers</li>
              </ul>
              <p className="note" style={{ marginTop: 14 }}>
                Use ids to correlate: order, claim, entitlement, hold, ticket,
                connection.
              </p>
            </section>

            <section className="chapter" id="end">
              <span id="creator-api-base-url-and-auth" />
              <p className="kicker">Reference</p>
              <h2 className="sec">Endpoints</h2>
              <p className="note">
                Paths are relative to the environment’s base URL. The full
                request and response shapes stay in the Markdown guide.
              </p>
              <table className="ref">
                <thead>
                  <tr>
                    <th>Environment</th>
                    <th>Base URL</th>
                    <th>What to know</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="k">Production</td>
                    <td>https://flea-market-dashboard.onrender.com</td>
                    <td>
                      Public dashboard origin. Use an origin you already
                      checked.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Staging</td>
                    <td>https://flea-market-dashboard.onrender.com</td>
                    <td>
                      Test sales here. Free instances sleep, and can take about
                      a minute to wake.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Development</td>
                    <td>http://127.0.0.1:8080</td>
                    <td>Local stack. The dashboard proxies /v1 and /auth.</td>
                  </tr>
                </tbody>
              </table>
              <table className="ref" style={{ marginTop: 22 }}>
                <thead>
                  <tr>
                    <th>Area</th>
                    <th>Who calls</th>
                    <th>What it is for</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="k">Auth</td>
                    <td>Creator browser</td>
                    <td>Sign-in, the current creator, sign-out.</td>
                  </tr>
                  <tr>
                    <td className="k">Setup</td>
                    <td>Creator</td>
                    <td>
                      Keys, projects, endpoints, plans, offers, provider price,
                      coupons.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Public buyer</td>
                    <td>Buyer</td>
                    <td>
                      Offer, coupon quote, checkout, purchase status, claim,
                      ticket.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Recovery</td>
                    <td>Buyer</td>
                    <td>Email, code, recoverable orders, purchase handle.</td>
                  </tr>
                  <tr>
                    <td className="k">Direct sale</td>
                    <td>Creator, or an integration link</td>
                    <td>Ticket link, claim code, item integration links.</td>
                  </tr>
                  <tr id="paid-notice">
                    <td className="k">Paid notice</td>
                    <td>Creator service</td>
                    <td>
                      Authenticated statement that the provider payment
                      completed.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Usage</td>
                    <td>Creator service</td>
                    <td>Hold, settle, release, balance.</td>
                  </tr>
                  <tr>
                    <td className="k">Records</td>
                    <td>Creator</td>
                    <td>
                      Orders, entitlements, claims, audit, alerts, provider
                      fees.
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section className="chapter" id="err">
              <p className="kicker">Reference</p>
              <h2 className="sec">Errors</h2>
              <p className="note">
                Every error body is a code, a message, and a request id. These
                are the failures a person is most likely to meet. The full lists
                stay in the Markdown guide.
              </p>
              <table className="ref">
                <thead>
                  <tr>
                    <th>What you see</th>
                    <th>Likely cause</th>
                    <th>What to do</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="k">401</td>
                    <td>
                      Missing, malformed, or revoked key. A key route called
                      with an API key.
                    </td>
                    <td>
                      Send the server key as Bearer. Use the session to manage
                      keys.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Buyer paid, still pending</td>
                    <td>
                      Webhook not delivered, or the paid notice was not sent or
                      arrived after the payment window.
                    </td>
                    <td>
                      Check the paid notice. A browser redirect is not proof.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">expired</td>
                    <td>
                      The buyer did not pay within the 30-minute payment window.
                    </td>
                    <td>The order is closed; the buyer can buy again.</td>
                  </tr>
                  <tr>
                    <td className="k">422 endpoint</td>
                    <td>
                      Not public HTTPS, slower than 5 seconds, or the service is
                      asleep.
                    </td>
                    <td>
                      Wake staging, check the URL, and test from the console.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">409 on a retry</td>
                    <td>The idempotency key was already spent or expired.</td>
                    <td>
                      Reuse the original key only for the same sale. A new sale
                      needs a new key.
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Usage denied</td>
                    <td>Expired, revoked, or not enough budget.</td>
                    <td>Read the balance. Do not run the work.</td>
                  </tr>
                  <tr>
                    <td className="k">Usage timeout</td>
                    <td>The ledger passed 250 ms or was unavailable.</td>
                    <td>
                      Fail closed. Retry the hold with the same key and body.
                    </td>
                  </tr>
                </tbody>
              </table>
              <h2 className="sec" style={{ marginTop: 28 }}>
                Limits worth keeping nearby
              </h2>
              <table className="ref">
                <thead>
                  <tr>
                    <th>Limit</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="k">Endpoint call</td>
                    <td>5 seconds, response up to 16 KiB</td>
                  </tr>
                  <tr>
                    <td className="k">Usage budget</td>
                    <td>250 ms, then deny</td>
                  </tr>
                  <tr>
                    <td className="k">Usage hold</td>
                    <td>
                      <span className="mono">ttl_seconds</span>, default 300 s
                      (1 s to 1 h); unused units return at settle or expiry
                    </td>
                  </tr>
                  <tr>
                    <td className="k">Ticket link</td>
                    <td>30 days, shown once</td>
                  </tr>
                  <tr>
                    <td className="k">Recovery code</td>
                    <td>6 digits, 15 minutes, five attempts</td>
                  </tr>
                  <tr>
                    <td className="k">Recovery session</td>
                    <td>10 minutes</td>
                  </tr>
                  <tr>
                    <td className="k">Recovery email</td>
                    <td>Deleted no later than 30 days after checkout</td>
                  </tr>
                </tbody>
              </table>
            </section>
          </main>
        </div>
      </section>
    </div>
  );
}
