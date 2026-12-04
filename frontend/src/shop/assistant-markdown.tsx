import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export default function AssistantMarkdown({ text }: { text: string }) {
  return <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['a', 'img', 'input']} unwrapDisallowed>{text}</Markdown>
}
