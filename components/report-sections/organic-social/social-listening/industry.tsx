// The industry topic, laid out as the approved mockup (docs/social-listening/mock.template.html, #view-industry): the
// Results tile (the three share tiles removed 2026-12-01), results over time, share of sentiment, sentiment year to
// date (each chart card on a row of its own since 2026-11-24), sentiment over time, sentiment by media type, keyword
// themes with the top conversation themes box, key takeaways, keyword appendix. Server component.
import { AnalysisOnly, ConversationThemes, SourceLine, Toggled, fmt, notesFor, short, vsLabel, type TopicPageProps } from './brand'
import { SlNotesPanel } from './notes-panel'
import { slCardTooltip, slTileTooltip } from '@/lib/organic-social/social-listening/tooltips'
import { Cloud, DailyLines, DailyStack, Donut, HBars, Key, Kpi, Legend, LineChart } from '../design/charts'
import { SlCard, SlJoinedCards, SlSection } from '../design/frames'
import { CARD_SURFACE, readableOn, SENTIMENT_COLORS } from '@/lib/organic-social/social-listening/colors'
import s from '../design/kit.module.css'

export function IndustryPage({ view, boxes, upload, topicName, cols, exporting, notes }: TopicPageProps) {
  const r = view.ready
  const daily = notesFor(notes, 'sl-i-daily', r ? r.daily.map((d) => d.day) : [])
  const label = vsLabel(view.month)
  return (
    <div className={s.view}>
      {upload}
      {r && (
        <>
          <SlSection title="Data" line={view.sampleLine}>
            {/* Only the Results tile (Savannah, 2026-12-01): the three sentiment shares and their points changes are on the
                Share of sentiment card below. The view model still builds all four tiles. */}
            <div className={`${s.grid} ${s.g4}`}>
              {r.tiles.filter((t) => t.unit !== '%').map((t) => (
                <Kpi key={t.title} title={t.title} value={t.value === null ? 'n/a' : short(t.value)} sub={t.value === null ? undefined : `${fmt(t.value)} exact`} delta={t.change} label={label} tooltip={slTileTooltip('industry', t.id)} />
              ))}
            </div>
            {boxes['i-kpis']}
          </SlSection>

          <SlSection>
            <SlCard title="Results over time" meta={`${fmt(r.results)} results`} box={boxes['i-daily']} tooltip={slCardTooltip('i-daily')}>
              <LineChart days={r.daily} color="#A08BFF" id="sl-gi" marks={daily.marks} />
              <SlNotesPanel notes={daily} title="Results over time" />
            </SlCard>
          </SlSection>

          <SlSection title="Sentiment">
            {/* The month-by-month card ("Sentiment, May to October") is removed, as Savannah's list asks (2026-11-24). Its box
                id i-ytd stays in SL_INDUSTRY_BOX_IDS, so any text written there keeps its view key; it is just not drawn. With
                its neighbour gone, share of sentiment has a full row of its own, like every other single card here. */}
            {/* Two boxes joined into one frame (Thomas, 2026-12-02): the donut fills the left, Positive, Neutral and Negative
                are rows on the right, and the one Share of sentiment analysis box (i-sent, unchanged) sits under both. */}
            <SlJoinedCards box={boxes['i-sent']}
              left={{ title: 'Share of sentiment', meta: 'All results', tooltip: slCardTooltip('i-sent'), bodyClassName: s.donutFill, children: <Donut counts={r.sentiment.counts} /> }}
              right={{ title: 'Sentiment breakdown', meta: '% of results', bodyClassName: s.breakdown,
                children: <Legend counts={r.sentiment.counts} pct={r.sentiment.pct} changes={r.sentiment.change} label={label} /> }} />
            <SlCard title="Sentiment over time" meta="Results per day" box={boxes['i-sentday']} tooltip={slCardTooltip('i-sentday')}>
              <Toggled id="i-sentday" cols={cols} exporting={exporting} line={<DailyLines rows={r.dailyBySentiment} />}
                columns={<><DailyStack rows={r.dailyBySentiment} /><Key items={[{ name: 'Positive', color: SENTIMENT_COLORS.pos }, { name: 'Neutral', color: SENTIMENT_COLORS.neu }, { name: 'Negative', color: SENTIMENT_COLORS.neg }]} /></>} />
            </SlCard>
            <SlCard title="Sentiment by media type" meta="Results per media type" box={boxes['i-cross']} tooltip={slCardTooltip('i-cross')}>
              <HBars rows={r.cross} />
            </SlCard>
          </SlSection>

        </>
      )}

      {(r || (view.show.conv && boxes['i-conv'])) && (
        <SlSection title="Themes">
          {r && (r.themeColors === 'sentiment' ? (
            // Unit H (F15): the export's colours are sentiment colours, so the cloud reads as brand's does.
            // No gray lines on this card in either colouring (Savannah, 2026-12-01); brand's card keeps its line.
            <SlCard title="Keyword themes" box={boxes['i-themes']} tooltip={slCardTooltip('i-themes')}>
              <Cloud themes={r.themes} colorFor={(t) => t.color} />
              <Key items={[{ name: 'Mostly positive', color: SENTIMENT_COLORS.pos }, { name: 'Mostly neutral', color: SENTIMENT_COLORS.neu }, { name: 'Mostly negative', color: SENTIMENT_COLORS.neg }]} />
            </SlCard>
          ) : (
            <SlCard title="Keyword themes" box={boxes['i-themes']} tooltip={slCardTooltip('i-themes')}>
              {/* Each theme in the export's own colour, made readable on the dark card (Savannah's walkthrough, 2026-12-02;
                  readableOn keeps a readable colour exactly and lightens a dark one, same hue). */}
              <Cloud themes={r.themes} colorFor={(t) => readableOn(t.color, CARD_SURFACE)} />
            </SlCard>
          ))}
          <ConversationThemes show={view.show.conv} box={boxes['i-conv']} />
        </SlSection>
      )}
      <AnalysisOnly title="Key takeaways" show={view.show.takeaways} box={boxes['i-takeaways']} />
      <AnalysisOnly title="Keyword appendix" show={view.show.keywords} box={boxes['i-keywords']} />

      {r && <SourceLine topicName={topicName} month={view.month} />}
    </div>
  )
}

