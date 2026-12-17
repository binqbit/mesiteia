import { ArrowRight, ExternalLink } from 'lucide-react'
import type { JiraChoice } from '../../../libs/common/jira-picker'
import type { Role } from '../../../libs/common/contract'

type Work = JiraChoice & { url?: string }

function IssueKey({ issue: { key, url } }: { issue: Work }) {
  return (
    <span className="task-key">
      {url?.startsWith('https://') ? (
        <a href={url} target="_blank" rel="noreferrer">
          {key}
          <ExternalLink />
        </a>
      ) : (
        key
      )}
    </span>
  )
}

export function WorkItem({ issue }: { issue: Work }) {
  return (
    <div className="issue">
      <IssueKey issue={issue} />
      <strong dir="auto">{issue.summary}</strong>
      <span className="tag">{issue.status}</span>
    </div>
  )
}

function Endpoint({ issue, label }: { issue: Work; label: string }) {
  return (
    <div>
      <div className="eyebrow">
        <IssueKey issue={issue} />
        <span>{label}</span>
      </div>
      <strong dir="auto">{issue.summary}</strong>
      <span className="tag">{issue.status}</span>
    </div>
  )
}

export function JiraLink({ search, adapter, role }: { search: Work; adapter: Work; role: Role }) {
  return (
    <div className="jira-link">
      <Endpoint issue={search} label={role === 'maya' ? 'Your task' : 'Blocking task'} />
      <span className="jira-direction">
        blocks <ArrowRight />
      </span>
      <Endpoint issue={adapter} label={role === 'sam' ? 'Your task' : 'Waiting task'} />
    </div>
  )
}
