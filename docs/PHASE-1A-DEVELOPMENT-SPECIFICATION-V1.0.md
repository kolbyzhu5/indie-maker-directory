# IndieMaker V2 — Phase 1A Development Specification V1.0

**Status:** Development Baseline — Ready for CodeBuddy Implementation  
**Product:** IndieMaker V2  
**Repository:** https://github.com/kolbyzhu5/indie-maker-directory-v2  
**Primary language:** English  
**Architecture principle:** Free First, Static First, AI-Native, Evidence-Grounded, Human-Controlled

---

# 1. Product Definition

## 1.1 Positioning

Global Indie Maker Resource & Discovery Platform.

English introduction:

Discover tools, skills, datasets and open-source projects built for independent makers.

The platform helps independent makers discover, understand, evaluate and use useful tools, technical resources and developer projects.

## 1.2 Product Strategy

Three progressive stages:

- Phase 1 — Resource Discovery.
- Phase 2 — AI Resource Intelligence.
- Phase 3 — Maker Ecosystem.

Phase 1A focuses on building a reliable resource discovery platform and its underlying data acquisition, verification and publishing pipeline.

Do not prematurely build a community, forum, marketplace, points system, complex account system or paid membership.

## 1.3 Target Users

Primary:
- Newsletter Creators.
- Independent developers and makers.
- AI builders.

Secondary:
- SaaS founders.
- Indie hackers.
- AI, business and technology creators.
- Technical marketers.

## 1.4 Product Principles

1. Overseas/global-first, English-first, Chinese as a secondary language.
2. Browsing must not require login.
3. Basic discovery remains free.
4. No paid ranking.
5. Resource quality matters more than resource quantity.
6. AI assists discovery and judgment; users retain decision-making control.
7. All important claims must be traceable to evidence.
8. Unknown information must remain unknown.
9. No AI-generated fake reviews, popularity metrics, compatibility claims or product features.
10. Keep the architecture portable and avoid unnecessary infrastructure.

---

# 2. Information Architecture

Main navigation:

1. Discover
2. AI Tools
3. Skills
4. Datasets
5. Open Source
6. Learn

The six areas belong to one unified platform.

## 2.1 URL Structure

- `/`
- `/discover/`
- `/tools/`
- `/skills/`
- `/datasets/`
- `/open-source/`
- `/learn/`
- `/categories/{slug}/`
- `/tags/{slug}/`
- `/collections/{slug}/`
- `/tools/{slug}/`
- `/skills/{slug}/`
- `/datasets/{slug}/`
- `/open-source/{slug}/`
- `/learn/{slug}/`
- `/search/?q={query}`

All URLs must be stable, lowercase and canonical.

Slug changes require redirects.

Do not generate thin SEO pages from arbitrary filter combinations.

Do not publish empty category pages.

---

# 3. Phase 1A Functional Scope

## 3.1 P0 — Required

### Homepage

- Editorial brand presentation.
- Cross-type resource discovery.
- Global search entry.
- Featured resource sections.
- Clear navigation to all resource categories.
- Real resource examples, not fabricated metrics.

### Discover

- Search.
- Resource type filters.
- Category filters.
- Pricing filters.
- Sorting.
- Resource cards.
- Empty, loading and error states.

### Resource Categories

- AI Tools.
- Skills.
- Datasets.
- Open Source.

Each category must support resource-specific metadata and filters.

### Search

Global search overlay:
- Cmd/Ctrl + K.
- Debounced search.
- Keyboard navigation.
- Enter opens the selected result.
- Escape closes.
- Outside click closes.
- View all opens `/search/`.

Search results page:
- Query parameter support.
- Search results.
- Type and category filters.
- Sorting.
- Empty and error states.

### Resource Detail

Required sections:
- Breadcrumbs.
- Resource type.
- Name and tagline.
- Description.
- Official website/repository CTA.
- Overview.
- Key Features.
- Who is it for?
- Technical Details.
- Limitations.
- Sources & Verification.
- Related Resources.

Never display an unsupported claim as verified information.

### Learn

- Learn index.
- Article detail.
- Editorial article layout.
- Article metadata.
- Related content.

### AI-Native Discovery

Implement a lightweight AI-assisted discovery experience.

The AI must:
1. Understand user intent.
2. Extract goals and constraints.
3. Identify relevant resource types.
4. Explain why suggested resources may fit.
5. Identify limitations and uncertainty.
6. Provide evidence links where applicable.

AI must not:
- Invent resource records.
- Invent product capabilities.
- Invent prices or licenses.
- Invent user reviews.
- Claim compatibility without evidence.
- Treat AI inference as verified fact.

If AI is unavailable, ordinary browsing and search must continue working.

## 3.2 P1 — Not Required for Initial Release

- Advanced Compare.
- Daily Discoveries.
- Editorial Radar.
- Persistent Watchlist.
- Newsletter automation.
- Complex resource monitoring.
- Advanced trend analysis.

Do not let P1 features delay P0 delivery.

## 3.3 Explicitly Out of Scope

- User account system.
- Social community.
- Forum.
- Creator marketplace.
- Paid membership.
- Paid ranking.
- Complex admin dashboard.
- Large-scale crawler.
- Fully autonomous publishing.
- Complex AI agents.
- Vector database.
- Complex RAG infrastructure.
- User-generated executable Skills.
- Automated execution of third-party scripts.

---

# 4. AI-Native Product Experience

AI is integrated into relevant stages of the user journey, not isolated in a decorative chatbot.

## 4.1 Discover

Understand natural-language intent.

Example:
"I want to build an AI research assistant with minimal infrastructure cost."

AI should identify:
- Intended outcome.
- Technical requirements.
- Budget constraints.
- Relevant resource types.
- Missing information.

## 4.2 Understand

Explain:
- What the resource does.
- Problems it solves.
- Main features.
- Intended audience.
- Technical requirements.
- Limitations.
- Evidence supporting important claims.

## 4.3 Compare

Phase 1A may expose basic comparison-ready metadata, but advanced comparison UI is P1.

## 4.4 Evaluate

Where evidence is available, explain:
- Maintenance status.
- Documentation quality.
- License restrictions.
- Compatibility.
- Maturity indicators.
- Known risks.

GitHub Stars and Forks are activity/popularity signals, not quality scores.

## 4.5 AI Reliability

Every AI-generated analysis must distinguish:

- `verified`
- `inferred`
- `unknown`
- `conflicting`

AI output must retain evidence references.

AI output must never silently overwrite canonical resource facts.

---

# 5. Technical Architecture

## 5.1 Approved Direction

- Astro.
- TypeScript.
- Zod.
- Git-based content storage.
- Orama search.
- Cloudflare Workers deployment path.
- Provider-agnostic server-side AI integration.

Vercel remains a possible future alternative.

## 5.2 Static-First Architecture

Use Astro static generation by default.

Do not introduce SSR or server runtime solely because it is available.

Use Cloudflare Workers when server-side functionality is genuinely required.

A pure static Astro site must not be forced to install an unnecessary Cloudflare adapter.

## 5.3 Content Storage

GitHub V2 private repository is the content master.

Cloudflare is deployment/runtime infrastructure, not the primary content database.

Orama indexes are generated during build.

No database in Phase 1A.

Do not introduce:
- Supabase.
- Firebase.
- Paid CMS.
- External search SaaS.
- Vector database.
- Standalone server.

Any proposed exception requires a written technical justification and explicit approval.

## 5.4 AI Provider Adapter

Implement an isolated server-side provider abstraction.

Requirements:
- Provider-independent interface.
- Model configurable through environment variables.
- API keys stored only in server-side secrets.
- No hard-coded model assumptions.
- Structured output validation.
- Timeout and retry handling.
- Error handling.
- Token/cost tracking where practical.
- AI failures must not corrupt resource data.

Do not commit API keys or secrets.

Do not call AI providers directly from browser code.

## 5.5 Cost Policy

Free First.

Before adding any external service, document:
- License and terms.
- Free quota.
- Rate limits.
- Overage pricing.
- Commercial-use restrictions.
- Data retention/privacy implications.
- Alternative providers.

No paid service or paid plan may be activated without explicit approval.

Do not promise that the entire service will remain free forever.

---

# 6. Resource Data Contract V1.2

## 6.1 Core Entities

Required conceptual entities:

1. Resource
2. Source
3. SourceRegistry
4. ResourceSource
5. VerificationRecord
6. CandidateResource
7. DiscoveryRun
8. RawSnapshot
9. Category
10. Tag
11. Article
12. Collection
13. AIAnalysis

## 6.2 Resource

Common fields:

- id
- slug
- name
- tagline
- description
- resourceType
- websiteUrl
- logoUrl
- pricingModel
- primaryCategoryId
- secondaryCategoryIds
- tags
- status
- language
- createdAt
- updatedAt
- lastVerifiedAt

Resource types:

- `ai_tool`
- `skill`
- `dataset`
- `open_source`

Pricing models:

- `free`
- `freemium`
- `paid`
- `usage_based`
- `contact_sales`
- `unknown`

License types:

- `open_source`
- `source_available`
- `proprietary`
- `public_domain`
- `unknown`

Status:

- `draft`
- `in_review`
- `published`
- `needs_review`
- `archived`

Pricing and license are independent fields.

A free-to-use resource is not automatically open source.

A publicly accessible dataset is not automatically commercially reusable.

## 6.3 Resource-Specific Metadata

### AI Tool

- toolCategories
- supportedModels
- integrations
- apiAvailable
- deploymentOptions

### Skill

- skillFormat
- compatibleAgents
- supportedPlatforms
- installationMethod
- repositoryUrl

Distinguish Prompt, Agent Skill, Workflow and Automation.

Do not treat them as interchangeable.

### Dataset

- dataDomains
- formats
- sizeDescription
- license
- accessMethod
- updateFrequency

Record commercial-use and redistribution restrictions when known.

### Open Source

- repositoryUrl
- programmingLanguages
- license
- stars
- forks
- lastCommitAt
- archived status
- latest release metadata where available

Popularity metrics must be timestamped.

## 6.4 Schema Validation

Use four top-level discriminated union schemas:

- AiToolResourceSchema
- SkillResourceSchema
- DatasetResourceSchema
- OpenSourceResourceSchema

Each must use a literal `resourceType` and corresponding metadata schema.

Use strict object validation for controlled data contracts.

Cross-record validation:
- Published resources require credible evidence.
- Primary category must match resource type.
- Secondary categories must be valid.
- Slugs must be unique.
- Canonical URLs must be deduplicated.
- Resource metadata must match its type.
- No fabricated defaults.
- Invalid records must fail validation rather than silently pass.

## 6.5 SourceRegistry

Purpose: describe where and how data is discovered.

Fields:
- id
- name
- baseUrl
- sourceType
- accessMethod
- apiDocumentationUrl
- termsUrl
- license
- commercialUseAllowed
- attributionRequired
- rateLimitPolicy
- refreshFrequency
- enabled
- lastCheckedAt

Do not assume public access means unrestricted commercial use.

## 6.6 Source

Purpose: identify evidence for a specific resource.

Fields:
- id
- url
- domain
- sourceType
- title
- publisher
- publishedAt
- fetchedAt
- contentHash
- status

## 6.7 ResourceSource

Fields:
- resourceId
- sourceId
- relationship
- isPrimary

One resource may have multiple evidence sources.

## 6.8 VerificationRecord

Fields:
- resourceId
- fieldOrTopic
- sourceId
- result
- evidenceSummary
- verifiedAt
- verificationMethod

Verification must be field/topic-specific where practical.

## 6.9 CandidateResource

Purpose: hold discovered but unpublished resources.

Fields:
- id
- canonicalUrl
- resourceType
- discoveredFrom
- rawMetadata
- normalizedMetadata
- deduplicationKey
- candidateStatus
- firstDiscoveredAt
- lastDiscoveredAt
- aiAnalysisStatus
- reviewStatus
- rejectionReason

Candidate records must never appear on public pages or search indexes.

## 6.10 DiscoveryRun

Fields:
- id
- sourceRegistryId
- startedAt
- completedAt
- status
- candidatesFound
- candidatesNew
- candidatesUpdated
- duplicates
- errors
- summary

## 6.11 RawSnapshot

Store only necessary raw metadata and evidence.

Fields:
- id
- candidateId
- sourceUrl
- fetchedAt
- contentHash
- selectedMetadata
- evidenceExcerpt
- retentionPolicy

Do not store entire crawled websites by default.

Large temporary responses must not enter the Git repository.

## 6.12 AIAnalysis

Keep AI analysis separate from canonical Resource facts.

Fields may include:
- summary
- problemsSolved
- keyFeatures
- idealFor
- limitations
- technicalRequirements
- useCases
- evidenceReferences
- confidence
- generatedAt
- model
- promptVersion

AIAnalysis must be reproducible and independently replaceable.

---

# 7. Internet Resource Discovery Pipeline

## 7.1 Pipeline

Internet Sources
→ Source Registry
→ Discovery Adapters
→ Candidate Pool
→ Metadata Collection
→ Deduplication
→ AI Analysis
→ Evidence Verification
→ Human Review
→ Git Content Publishing
→ Astro Build
→ Orama Index
→ Cloudflare Deployment

## 7.2 Source Categories

### Official Sources

Priority for factual verification:
- Official product websites.
- Official documentation.
- Official APIs.
- Official pricing pages.
- Official license pages.
- Official GitHub repositories.
- Official changelogs.

### Ecosystem Platforms

Initial candidates:
- GitHub.
- Hugging Face.
- npm.
- PyPI.
- Official Skills repositories.

### Community and Discovery Platforms

Potential sources:
- Hacker News.
- Product Hunt.
- Reddit.
- Developer communities.
- Newsletters.

Community sources are discovery and sentiment signals, not authoritative proof of product facts.

Product Hunt API must not be used commercially until its current API terms and required permission have been verified. Manual discovery is acceptable where platform terms permit.

### Other Sources

- RSS/Atom.
- Search results.
- Research institutions.
- Public data portals.
- Government open data sources.

## 7.3 Initial Adapters

P0:
- GitHub.
- Hugging Face.
- Official RSS/Atom.
- Official public pages.

The adapter architecture must allow new sources without changing the core Resource schema.

## 7.4 Adapter Interface

Each adapter must:
- Identify its source registry entry.
- Fetch permitted data.
- Normalize output.
- Preserve original source URL.
- Record retrieval timestamp.
- Handle pagination.
- Respect rate limits.
- Handle errors independently.
- Return structured candidate records.

One adapter failure must not stop other adapters.

## 7.5 Deduplication

Use:
1. Canonical URL.
2. Repository URL.
3. Stable platform identifier.
4. Normalized name/domain as secondary signals.

Do not merge two resources solely because their names are similar.

Potential duplicates must be reviewable.

## 7.6 Collection Rules

- Official APIs first.
- Official RSS/Atom second.
- Official public pages where permitted.
- Search discovery.
- Manual submissions.
- Paid APIs only with explicit approval.

Do not bypass authentication, access controls or platform restrictions.

Do not assume public pages may be bulk-crawled or republished.

---

# 8. Resource Operations Workflow

Lifecycle:

Discovery
→ Collection
→ AI Analysis
→ Source Verification
→ Human Review
→ Publishing
→ Monitoring
→ Re-verification
→ Update or Archive

## 8.1 Review Rules

A resource may only become public after:
- Schema validation.
- Duplicate check.
- Source verification.
- Required metadata review.
- Human approval.
- Build validation.

AI must not publish automatically.

## 8.2 Candidate States

Recommended lifecycle:

- `new`
- `collected`
- `analyzed`
- `needs_review`
- `approved`
- `rejected`
- `published`
- `archived`

Implement valid state transitions.

Do not allow arbitrary state changes that bypass review.

## 8.3 Publishing

Publishing must:
- Promote approved canonical content into the formal resource directory.
- Preserve evidence references.
- Validate the complete content repository.
- Rebuild search indexes.
- Run build checks.
- Preserve Git history.

Rejected candidates must not be published.

## 8.4 Monitoring

Separate discovery from monitoring.

Discovery finds new resources.

Monitoring checks existing resources for:
- Website availability.
- Documentation changes.
- Pricing changes.
- License changes.
- GitHub archived status.
- Commit activity.
- Release changes.

Detected changes create review items, not automatic public updates.

---

# 9. Data Storage and Repository Structure

Suggested structure:

```text
/
├── src/
│   ├── components/
│   ├── layouts/
│   ├── pages/
│   ├── styles/
│   └── lib/
│       ├── search/
│       ├── ai/
│       ├── resources/
│       └── validation/
├── content/
│   ├── resources/
│   │   ├── ai-tools/
│   │   ├── skills/
│   │   ├── datasets/
│   │   └── open-source/
│   ├── articles/
│   ├── categories/
│   ├── tags/
│   └── collections/
├── data/
│   ├── source-registry/
│   └── taxonomy/
├── internal/
│   ├── candidates/
│   ├── discovery-runs/
│   ├── snapshots/
│   └── review-queue/
├── scripts/
│   ├── discover/
│   ├── validate/
│   ├── deduplicate/
│   ├── publish/
│   └── build-search/
├── tests/
├── docs/
└── package.json
```

Adjust the exact layout if necessary, but preserve the separation between public content and internal discovery data.

Internal directories must not be imported into public pages or search indexes.

Never commit secrets, large raw webpage dumps, downloaded datasets or temporary build artifacts.

---

# 10. Taxonomy V1.0

## 10.1 AI Tools

- AI Coding
  - Coding Assistants
  - AI IDEs
  - Code Generation
  - Code Review
- AI Agents
  - Agent Platforms
  - Agent Builders
  - Agent Frameworks
- AI Writing
  - Writing Assistants
  - Content Generation
  - Editing
- AI Research
  - Research Assistants
  - Knowledge Management
  - Search
- AI Image & Design
  - Image Generation
  - Graphic Design
  - UI Design
- AI Video
  - Video Generation
  - Video Editing
  - Avatar
- AI Audio
  - Voice Generation
  - Speech Recognition
  - Music
- AI Automation
  - Workflow Automation
  - Browser Automation
  - RPA
- AI Data
  - Data Analysis
  - Business Intelligence
  - Data Processing
- AI Productivity
  - Personal Assistants
  - Meeting Assistants
  - Productivity

## 10.2 Skills

- Coding Skills
- Research Skills
- Content Skills
- Agent Skills
- Automation Skills
- Data Skills
- Design Skills
- Business Skills

## 10.3 Datasets

- Text & NLP
- Code
- Image
- Audio
- Video
- Multimodal
- Structured Data
- Science & Research
- Business & Finance
- Geospatial

## 10.4 Open Source

- AI & Machine Learning
- Developer Tools
- Frameworks & Libraries
- Web Development
- Mobile Development
- Data & Database
- DevOps & Infrastructure
- Automation
- Design & Creative
- Security & Privacy

## 10.5 Cross-Type Use Cases

- Build an AI Application.
- Build an AI Agent.
- Build a SaaS Product.
- Build a Website.
- Automate Business Workflows.
- Create Content.
- Conduct Research.
- Analyze Data.
- Build a Developer Workflow.
- Launch and Grow a Product.

Governance:
- One primary category.
- Up to three justified secondary categories.
- Controlled tags.
- Controlled use-case vocabulary.
- No arbitrary tag-generated SEO pages.

---

# 11. Design and Interaction Standards

Visual direction:
- Premium Editorial + Modern Resource Discovery.
- Warm white/light grey.
- Dark text.
- Restrained accent color.
- Geist/Inter-like sans-serif.
- Restrained serif headings.
- Linear icons.
- Subtle borders, radius and shadows.
- Smooth but restrained motion.

Avoid:
- Purple gradients.
- Emoji as interface decoration.
- 3D visual decoration.
- Fake progress indicators.
- Fake metrics.
- Excessively complex dashboards.

Desktop:
- Maximum content width approximately 1200–1280px.

Mobile:
- Single-column layout.
- Full-screen search overlay.
- Touch-friendly controls.

Resource cards:
- Shared visual system.
- Adaptive metadata by resource type.
- No fabricated ratings or metrics.

Every page must define:
- Loading state.
- Empty state.
- Error state.
- 404 state.
- Mobile layout.

---

# 12. SEO and Performance

- English-first metadata.
- Unique title and description.
- Canonical URLs.
- Sitemap.
- robots.txt.
- Open Graph metadata.
- Structured data only when content supports it.
- Stable slugs.
- Redirects for changed slugs.
- Noindex for internal/private pages.
- No thin filter-generated pages.
- Semantic HTML.
- Accessible keyboard navigation.
- Responsive images.
- Minimal client-side JavaScript.
- Static rendering wherever possible.

Do not fabricate reviews, aggregate ratings, author credentials or structured-data fields.

---

# 13. Security and Data Governance

1. Treat third-party content as untrusted input.
2. Defend AI prompts against prompt injection.
3. Never execute third-party Skill scripts in Phase 1A.
4. Restrict outbound fetching to permitted protocols and destinations.
5. Defend against SSRF.
6. Validate redirects and resolved IP addresses.
7. Limit response sizes and content types.
8. Do not fetch arbitrary user-provided URLs without controls.
9. Store secrets only in environment secrets.
10. Keep internal candidate data private.
11. Do not publish private or restricted data.
12. Record source attribution and licensing requirements.
13. Respect rate limits and platform terms.
14. Do not introduce paid services without approval.

---

# 14. V1/V2 Isolation — Critical Requirement

V1:
- Repository: https://github.com/kolbyzhu5/indiemaker-directory
- Production site: https://indiemaker.cn/
- Local directory: `/Users/kolbyzhu/indiemaker`

V2:
- Repository: https://github.com/kolbyzhu5/indie-maker-directory-v2
- Local directory: `/Users/kolbyzhu/indiemaker-v2`

V1 remains live and independent.

V2 must not:
- Modify V1 source code.
- Change V1 deployment.
- Change V1 DNS or domain.
- Change V1 SEO.
- Change V1 content feeds.
- Change V1 database or secrets.
- Share production credentials.
- Deploy to V1 infrastructure.
- Redirect V1 traffic.
- Replace or merge V1.

V1 may only be used as a read-only reference.

Any shared infrastructure, migration, domain switch or V1 retirement requires separate explicit approval.

---

# 15. Backup and Recovery

Git history is not a complete backup strategy.

Before launch:
- Document backup scope.
- Document recovery procedure.
- Verify that the repository can be cloned independently.
- Verify that public content can be rebuilt from source.
- Verify that search indexes can be regenerated.
- Test deployment rollback.
- Record recovery evidence.

Do not claim backup and recovery are complete without a successful restore test.

---

# 16. Acceptance Criteria

## 16.1 Product

- All P0 pages work.
- Main navigation works.
- Search overlay works.
- Search results work.
- Filters work.
- Resource detail pages render correct metadata.
- Learn index and article pages work.
- Responsive layouts work.
- No fake metrics or placeholder content presented as real.

## 16.2 Data

- Four resource types validate correctly.
- Invalid resource types fail validation.
- Duplicate canonical resources are detected.
- Published resources have credible evidence.
- Unknown information stays unknown.
- Internal candidates never appear publicly.
- AI analysis does not overwrite canonical facts.
- Category and tag integrity checks pass.

## 16.3 Discovery

- GitHub adapter works with permitted API access.
- Hugging Face adapter works with permitted API access.
- RSS adapter works.
- Adapters normalize data into the shared candidate contract.
- Failed adapters do not block other adapters.
- Duplicate candidates are handled.
- Rate-limit responses are handled safely.
- Discovery runs produce auditable results.
- Retry does not destroy prior candidate data.

## 16.4 AI

- Provider configuration is externalized.
- API keys never appear in browser bundles.
- Structured output validates.
- AI failures are recoverable.
- Evidence references are preserved.
- Verified, inferred, unknown and conflicting states are distinguishable.
- AI cannot publish without human approval.

## 16.5 Search

- Search index builds from published resources only.
- Internal candidates are excluded.
- Search works across resource types.
- Search handles empty queries and no-result queries.
- Search index can be regenerated from Git content.

## 16.6 Security

- No secrets committed.
- No unrestricted URL fetching.
- SSRF protections tested.
- No third-party scripts executed.
- Internal candidate routes are not publicly accessible.
- V1/V2 isolation verified.

## 16.7 Engineering

- TypeScript checks pass.
- Schema tests pass.
- Unit tests pass.
- Integration tests pass for adapters.
- Production build passes.
- No unresolved critical errors.
- Deployment target and configuration documented.
- Backup/restore procedure tested before launch.

---

# 17. Delivery Definition

Phase 1A is complete only when:

1. P0 product pages are implemented.
2. Resource data contract is implemented and tested.
3. Initial internet discovery adapters work.
4. Candidate pool and deduplication work.
5. AI-assisted analysis works with evidence constraints.
6. Human review and publishing workflow works.
7. Published resources feed the Astro site.
8. Orama search index is generated and usable.
9. Security and isolation tests pass.
10. Build and deployment are verified.
11. Backup and restore are tested.
12. A final audit report includes actual test output and evidence.

A feature is not complete merely because a page or button exists.

A feature is complete only when its behavior, data flow, error handling and acceptance criteria have been verified.
