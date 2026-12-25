import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { extnameText } from '@shared/path-text'
import { FilterChip, IconButton } from '../components/Button'
import { Tooltip } from '../components/Tooltip'
import { TagFormDialog } from './TagFormDialog'
import { TAG_CATALOG, TAG_GROUPS, type TagDefinition, type TagGroup } from './catalog'
import { useApp } from '../state/AppContext'

export function TagShelf({ onClose }: { onClose?: () => void }): ReactNode {
  const { t } = useTranslation()
  const { activeTab, editorRef, setPanel, showToast } = useApp()
  const [group, setGroup] = useState<TagGroup>('structure')
  const [formTag, setFormTag] = useState<TagDefinition | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [formSession, setFormSession] = useState(0)

  const extension = activeTab ? extnameText(activeTab.name) : ''
  const enabled = extension === '.html' || extension === '.htm' || extension === '.php'

  const tags = useMemo(
    () => TAG_CATALOG.filter((tag) => tag.group === group),
    [group]
  )

  const insert = (tag: TagDefinition): void => {
    if (!enabled) {
      showToast('tags.disabled', 'error')
      return
    }
    if (tag.form) {
      setFormTag(tag)
      setFormSession((session) => session + 1)
      setFormOpen(true)
      return
    }
    if (!tag.spec || !editorRef.current) {
      showToast('errors.generic', 'error')
      return
    }
    editorRef.current.insertTag(tag.spec)
  }

  return (
    <section className={`tag-shelf${enabled ? '' : ' is-disabled'}`} aria-label={t('tags.title')}>
      <div className="tag-shelf__header">
        <div className="tag-shelf__heading">
          <h2 className="md-title-small">{t('tags.title')}</h2>
          <p className="md-body-small tag-shelf__hint">{enabled ? t('tags.hint') : t('tags.disabled')}</p>
        </div>
        <IconButton
          icon="chevronDown"
          label={t('tags.hide')}
          dense
          onClick={() => (onClose ? onClose() : setPanel('tags', false))}
        />
      </div>

      <div className="tag-shelf__groups" role="group" aria-label={t('tags.groupsLabel')}>
        {TAG_GROUPS.map((item) => (
          <FilterChip
            key={item}
            selected={group === item}
            onClick={() => setGroup(item)}
          >
            {t(`tags.groups.${item}`)}
          </FilterChip>
        ))}
      </div>

      <div className="tag-shelf__tags" role="group" aria-label={t('tags.listLabel')}>
        {tags.map((tag) => {
          const hint = t(`tags.hints.${tag.id}`)
          return (
            <Tooltip key={tag.id} content={hint} side="top">
              <button
                type="button"
                className="tag-button"
                disabled={!enabled}
                aria-label={`${hint} (${tag.glyph})`}
                onClick={() => insert(tag)}
              >
                <span className="tag-button__glyph">{tag.glyph}</span>
              </button>
            </Tooltip>
          )
        })}
      </div>

      {formTag ? (
        <TagFormDialog
          key={`${formTag.id}:${formSession}`}
          tag={formTag}
          open={formOpen}
          onClose={() => setFormOpen(false)}
        />
      ) : null}
    </section>
  )
}
