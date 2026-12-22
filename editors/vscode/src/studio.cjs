// Studio tests location.hash for a literal "#code=". Serializing a VS Code
// Uri can turn the separator into %3D. Keep the already encoded URL as a
// string so the opener preserves it, including % and # inside the source.
exports.openStudio = async (text, { window, env }) => {
  const answer = await window.showInformationMessage(
    'Open this contract in CWScript Studio?',
    {
      modal: true,
      detail:
        'The URL contains the full current buffer. Browser history and anyone with the link can read it.',
    },
    'Open Studio'
  )
  if (answer !== 'Open Studio') return
  const url = 'https://cwscript.com/studio/#code=' + encodeURIComponent(text)
  if (!(await env.openExternal(url))) throw Error('Unable to open Studio.')
}
