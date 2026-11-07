# PEN-Plus NCD Reporting Dashboard: Mentees, Groups and Tools (Video Script)

**Runtime:** about 30 minutes
**Format:** desktop screen recording at 1440×900, with voice-over; parts 3 and 4 briefly show the tablet app
**Signed in as:** Admin User (sees every district)
**Audience:** programme managers and district admins

The reporting dashboard is shown three ways: following **one mentee** (parts 2–4), following **a group of mentees** (part 5), and finding the **tools where mentees are most lacking** (part 6). Administration is covered in a separate video. Narration is timed at about 2.5 words per second, with time left for clicking.

Reports marked **Pro** in the menu are named as Pro in the narration.

## Before recording

- [ ] **Reset the demo data**, then run `php artisan sync:couchdb` in reporting.
- [ ] On **Exports**, click **Generate all reports** so the list shows today's files.
- [ ] Sign in to reporting as **admin@penplus.local**. Open the tablet app in a second window as **Evaluator User**.
- [ ] Parts 3 and 4 change data on the tablet. Run `php artisan sync:couchdb` after each tablet step (the recorder does this between scenes).
- [ ] Day counts such as "days open" grow every day, so the narration avoids exact day counts.

**Who's who**

| Mentee | District | Story |
|---|---|---|
| Tendai Moyo | Chiredzi | One journey visit by visit, then reaching competency |
| Simbarashe Gumbo | Masvingo | Struggling; high-risk alerts; an overdue gap followed to resolution |
| Tafadzwa Mhlanga | Masvingo | Just started; the group's weakest tools |
| Rumbidzai Zhou | Masvingo | The group's one completed journey |
| Kudzai Banda | Masvingo | Echocardiogram activity |
| Nyasha Dube | Chiredzi | Competencies not assessable at Musisinyane |

---

# Part 1: The programme at a glance (0:00–3:30)

## 0:00–0:45 | Introduction

**On screen:** The sign-in page.

**Narration:**

"Welcome to the PEN-Plus NCD reporting dashboard. Everything mentors record on their tablets arrives here, and is turned into reports.

We'll look at it three ways: following one mentee from visit to visit, following a group of mentees, such as a district, and finding the tools where mentees are most lacking."

## 0:45–1:45 | Signing in and what you can see

**On screen:** Sign in as Admin User. Point to the menu, then to a **Pro** label.

**Narration:**

"Each person signs in with their own account. Programme administrators see every district, and district admins see only their own. Mentors can sign in too, and see every district, because they move between facilities.

The menu groups the reports. Reports marked Pro belong to the Pro package. We've included them in this demo so you can see what they add, and we'll point them out as we go."

## 1:45–2:15 | Insights and filters

**On screen:** On the dashboard, click **Show** on the Insights panel, then hide it.

**Narration:**

"Every report starts with an Insights panel explaining what it shows and how to read it. Most reports can be filtered by tool, district, facility or mentee."

## 2:15–3:30 | The dashboard

**On screen:** Point to the four cards, then the **Competence by tool** table, then **Active journeys**.

**Narration:**

"The dashboard is the starting point. A journey is one mentee's progress on one tool, from the first visit until they're competent.

There are fifteen journeys. Four have reached competency, taking just under four sessions on average, and ten gaps are still open.

Competence by tool breaks this down, and every count opens the journeys behind it. Active journeys lists mentees still working towards competency. Let's follow one of them."

---

# Part 2: One mentee, visit by visit (3:30–9:30)

## 3:30–4:15 | Finding a mentee

**On screen:** Open **Journey Status**. Choose **Tendai Moyo** in the Mentee filter. Point to the Diabetes row: "35 of 37", In Progress, 1 open gap.

**Narration:**

"Journey Status lists every journey, and the filters find any mentee quickly.

Tendai Moyo, a nurse at Chikombedzi, has achieved thirty-five of the thirty-seven required diabetes competencies. A competency is achieved once its most recent score is four or five, the same rule the tablet uses."

## 4:15–5:30 | Every visit

**On screen:** Click **View all sessions** on the Diabetes row. Point to each session row and the **Required achieved** column, then a change line between visits.

**Narration:**

"Here is every visit, with the phase and how many competencies were scored.

After each visit you can see where Tendai stood: none achieved after the first visit, then sixteen, twenty-eight, and thirty-five. Later visits scored fewer competencies, because the mentor focused on what was still missing. The change between visits compares each competency with its own earlier score, so it's a fair comparison."

## 5:30–7:30 | The heatmap

**On screen:** Open the **Heatmap**. Point to the Insights cards and **Needs attention** (D23, D24). Open the **Scoring key** and point to the Mentee and Mentor columns, then close it. Scroll to the grid: the colours, a red outline, hover a cell to show its Mentee and Mentor meaning, and the **Latest** column on D13 (2, 2, 5 → Latest 5).

**Narration:**

"The heatmap shows the whole journey at once, like the paper tool: competencies down the side, visits across the top.

At the top, the insights summarise it. Two competencies still need attention: D23, the yearly eye check, and D24, yearly kidney screening. Both last scored three.

The scoring key follows the paper tool. Each score has a Mentee meaning and a Mentor meaning: a three means satisfactory competency, and the mentor 'needed to prompt'. Hover over any score to see both.

Green is four or five, yellow is three, and red is one or two. A red outline marks a score lower than the one before. The Latest column is the score that counts for competency. D13 started at two and is now five, so it's achieved."

## 7:30–8:30 | One visit in detail

**On screen:** Back to the sessions, then **View report** on session 2. Point to the score distribution and the comparison with earlier scores. Point to **Print / Save PDF**.

**Narration:**

"Each visit has its own report. This is Tendai's second visit, during initial intensive mentorship.

It shows how the scores were spread, which competencies stood out, and how they compare with earlier scores. Visits and heatmaps can be printed or saved as a PDF."

## 8:30–9:00 | Progress as a chart

**On screen:** Open **Score Trajectory**. Choose **Diabetes Mellitus**, then **Tendai Moyo (4 sessions)**.

**Narration:**

"Score Trajectory shows the same journey as a chart. Tendai's climb towards competency is clear."

## 9:00–9:30 | Tendai's open gap

**On screen:** Back on Journey Status, click Tendai's open gap count. Point to the gap: "Annual kidney screening: orders urine protein but not creatinine".

**Narration:**

"There's one open gap: Tendai orders urine protein for kidney screening, but not creatinine. It matches D24, one of the two competencies still to achieve."

---

# Part 3: Reaching competency (9:30–12:00)

## 9:30–10:15 | The visit on the tablet

**On screen:** The tablet app: Tendai's Diabetes journey after the new visit, with the **Fully Competent · 1 not assessable** banner.

**Narration:**

"In the monitoring app video, Tendai's mentor recorded a new visit. D24 scored four. D23 was marked not assessable, because there's no eye clinic in the district to refer to. On the tablet, the journey is now complete.

Once the tablet syncs, reporting picks it up."

## 10:15–11:15 | The journey in reporting

**On screen:** Reporting: **Journey Status** filtered to Tendai. Point to Diabetes: Fully Competent · 1 not assessable, sessions and days to competence. Open the **Heatmap** and point to the new visit's column and D23's ⊘ in the Latest column.

**Narration:**

"Tendai's diabetes journey now shows Fully Competent, with one competency not assessable, and how many visits and days it took.

On the heatmap, D24 is now four, and D23 shows the not-assessable symbol. It no longer counts towards competency, so Tendai isn't held back by a service the district doesn't have."

## 11:15–12:00 | The programme view updates

**On screen:** Open the dashboard and point to **Recent completions** (Tendai first). Then open **Time to Competence** (Pro).

**Narration:**

"On the dashboard, Tendai is now the most recent completion. Time to Competence, a Pro report, measures the days from the first visit to competency for every completed journey, and compares tools."

---

# Part 4: A mentee who is struggling, and a gap followed through (12:00–18:00)

## 12:00–12:45 | Struggling mentees

**On screen:** Open **Struggling Mentees**. Point to the chart: the red, amber and green bars and the dashed line at 4. Point to Simbarashe Gumbo.

**Narration:**

"Not every mentee progresses as quickly. Struggling Mentees ranks mentees by the average of their latest scores, lowest first. Simbarashe Gumbo, at Mucheke, has had several visits and is still low."

## 12:45–13:45 | High-risk alerts

**On screen:** Open **High-Risk Alerts** (Pro). Point to Simbarashe's two alerts: D17 (symptomatic hypoglycaemia) and E10 (epilepsy drug selection), both scored 1.

**Narration:**

"High-Risk Alerts, a Pro report, watches the competencies that matter most for patient safety, and lists every mentee whose latest score on one of them is one or two.

Two alerts are Simbarashe's: managing symptomatic hypoglycaemia, and choosing epilepsy medicines step by step. Both scored one."

## 13:45–14:30 | Simbarashe's gaps

**On screen:** Click **Sessions** on the epilepsy alert: 0 of 16 required achieved after five visits. Open the journey's gaps: Open, Overdue · Being addressed, Open.

**Narration:**

"After five visits, Simbarashe hasn't yet achieved any of the sixteen required epilepsy competencies, and has three open gaps. One, about taking a seizure history, is being addressed but is now overdue. Let's follow it."

## 14:30–15:15 | Finding overdue gaps

**On screen:** Open **Gap Overview**, point to the cards (open, being addressed, overdue, resolved). Open the gap list and set **Resolution** to **Overdue**.

**Narration:**

"Gap Overview counts every gap: open, being addressed, overdue or resolved, and how long gaps take to resolve. In the gap list you can filter to the overdue ones, the gaps to chase first."

## 15:15–16:15 | The gap and its history

**On screen:** Open Simbarashe's gap report. Point to **Being addressed** and **Overdue**, the **Address by** date in red, then the **History**: Identified, Being addressed with its note.

**Narration:**

"The gap report shows what was found, the plan, and its history. The gap was identified in September. Two weeks later the mentor started working on it, planning to address it within a month, with a note: practise witness history on the next two visits. That date has passed."

## 16:15–17:00 | Resolving it on the tablet

**On screen:** The tablet app, **Gaps** page: on Simbarashe's gap, tap **Update status**, choose **Resolved**, set **Resolved on** to the last visit's date, add a note, save.

**Narration:**

"Gaps are updated on the tablet, by the mentor. This gap was dealt with at the last visit, so the mentor marks it resolved, on that day, with a note on how."

## 17:00–18:00 | The resolution in reporting

**On screen:** Reporting: reload the gap report. Point to **Resolved**, the full **History**, and the days to resolve. Then **Gap Overview**: overdue back to zero.

**Narration:**

"After the sync, reporting shows the gap as resolved. The history runs from identified, to being addressed, to resolved, with each date, the mentor's name and their notes.

In Gap Overview, the overdue count is back to zero. If the problem comes back, the mentor can reopen the gap, and its history keeps the earlier resolution."

---

# Part 5: Following a group of mentees (18:00–23:45)

## 18:00–18:45 | Choosing a group

**On screen:** Open **Journey Status** and choose **Masvingo** in the District filter. Point to the seven journeys and Rumbidzai Zhou's Fully Competent diabetes row.

**Narration:**

"The same reports follow a group. A group can be a district, a facility, a tool, or a combination.

Here is Masvingo district: four mentees on seven journeys. Only one journey is complete so far: Rumbidzai Zhou's diabetes, in three visits."

## 18:45–19:45 | How the group progresses

**On screen:** Open **Cohort Progress**, choose **Masvingo**. Point to the session breakdown. Then switch the district to **Chiredzi** and point to the same rows.

**Narration:**

"Cohort Progress shows where a group stands after each visit, on average, using each competency's latest score.

By the fourth visit, Masvingo's mentees have achieved under half of their required competencies. Switch to Chiredzi, and at the same point it's about three quarters. That's a prompt to ask why, and whether Masvingo needs more support."

## 19:45–20:30 | Who in the group needs help

**On screen:** Open **Struggling Mentees**, choose **Masvingo**. Point to Tafadzwa Mhlanga and Simbarashe Gumbo in red.

**Narration:**

"Struggling Mentees, filtered to the district, shows who is behind. Two of Masvingo's four mentees have a current average below three: Tafadzwa Mhlanga, who has only just started, and Simbarashe."

## 20:30–21:15 | Who hasn't been visited

**On screen:** Open **Needs Attention** (Pro), choose **Masvingo**. Point to the first row (Simbarashe Gumbo · Diabetes) and **Print / Save PDF**.

**Narration:**

"Needs Attention, a Pro report, lists journeys with no visit in the last thirty days, longest first. In Masvingo, Simbarashe's diabetes journey has waited longest. The list can be printed to plan the next round of visits."

## 21:15–22:15 | What the group hasn't covered

**On screen:** Open **Competency Coverage**, choose **Masvingo**. Point to Tafadzwa's kidney disease row (12 never evaluated) and **Show items**. Point to the **Evaluator** filter.

**Narration:**

"A mentee can't become competent until every required competency has been evaluated. Competency Coverage shows what each journey in the group hasn't covered yet. Tafadzwa's kidney disease journey has twelve required competencies never evaluated.

The evaluator filter shows journeys started by colleagues, so a mentor taking over a group knows where to begin."

## 22:15–23:00 | Facilities in the group

**On screen:** Open **Not Assessable**. Point to the **By facility and reason** table (Musisinyane: Medicine not available, S27 and S28), and the **Facility** filter.

**Narration:**

"Groups can also be facilities. Not Assessable shows, by facility, the competencies that can't be assessed. At Musisinyane, oral morphine isn't stocked, so two of Nyasha Dube's morphine competencies can't be assessed. Grouped this way, the marks show where medicines, tests and services are missing."

## 23:00–23:45 | Who is mentoring the group

**On screen:** Open **Evaluator Activity**, choose **Masvingo**. Point to the two mentors.

**Narration:**

"Evaluator Activity shows who is mentoring a group: in Masvingo, two mentors, with their visits, mentees and tools. Filter by month to check that every district is being visited regularly."

---

# Part 6: Where mentees are most lacking (23:45–29:15)

## 23:45–24:45 | Tools side by side

**On screen:** Open **Score Distribution**. Point to the **% Goal** column: Epilepsy 0%, Severe Hypertension 34.5%, Respiratory 47.1%; then Heart Diseases 100%. Hover a score column header.

**Narration:**

"Now the tools. Score Distribution compares them using each mentee's latest score on every competency. The % Goal column is the share of required competencies at four or five.

Heart diseases, liver and echocardiography are strong. The weakest are epilepsy, at zero, severe hypertension, at about a third, and respiratory diseases, under half."

## 24:45–25:45 | Hot spots

**On screen:** Open **Hot Spots** (Pro). Point to **Performance by Tool**, then the chart of the lowest-scoring competencies. Choose **Masvingo** in the District filter and point to the tool table again.

**Narration:**

"Hot Spots, a Pro report, ranks tools and competencies by mentees' latest scores. The same three tools come out lowest, and the chart names the individual competencies mentees find hardest.

Filtered to Masvingo, kidney disease and severe hypertension are the weakest there. Combining a group with a tool shows exactly where training is needed."

## 25:45–27:00 | Inside a tool

**On screen:** Click **Analyse** on Severe Hypertension, or open **Tool Analysis** and choose it. Point to the Insights line (weakest: Emergency and urgent care), then **Needs the most attention**: H15 and H17.

**Narration:**

"Tool Analysis looks inside one tool. For severe hypertension, the weakest section is emergency and urgent care. The competencies needing the most attention are H15, recognising acute organ damage that needs admission, and H17, managing a hypertensive emergency.

These are clear topics for training, and for the next mentorship visits."

## 27:00–27:45 | Who needs it

**On screen:** Open **Low-Score Watchlist** (Pro). Choose **Severe Hypertension** in the Tool filter. Click **View Mentees** on the first competency.

**Narration:**

"The Low-Score Watchlist, also Pro, turns that into names. For each competency, it lists the mentees whose latest score is below the competency level, so mentors know who to focus on."

## 27:45–28:30 | Gaps by tool

**On screen:** Open **Gap Overview**. Point to **Gaps by Tool**, then choose a **Domain**, such as Clinical Skills.

**Narration:**

"Gaps tell the same story in mentors' own words. Gap Overview shows which tools gather the most gaps and how quickly they're resolved. Filter by domain to see whether they're about knowledge, clinical skills or communication."

## 28:30–29:15 | Echocardiogram activity

**On screen:** Open **Echo Activity** (Pro). Point to the four cards, the **Accuracy by visit** chart, and Kudzai Banda's row (1/3, 3/5, 5/6, 7/8).

**Narration:**

"Echo Activity, a Pro report, brings together the two counts the Echocardiogram tool records at each visit: echocardiograms performed under supervision, and those with a correct final diagnosis. Kudzai Banda's accuracy has risen from one in three at the first visit to seven in eight. The counts never affect competency."

---

# Part 7: Close (29:15–30:30)

## 29:15–30:00 | Exports

**On screen:** Open **Exports**. Point to **Generate all reports** and a **Download** button.

**Narration:**

"Every report can be taken further. Exports creates spreadsheets of scores, journeys, gaps and mentor activity, every day and every Monday, and several reports have their own export button."

## 30:00–30:30 | Close

**On screen:** The dashboard.

**Narration:**

"One mentee, a group, or a whole tool: reporting follows every mentee until they're competent, and shows where support is needed most. Thank you for watching."

---
