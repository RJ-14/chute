import React from 'react';
import { modelsFor, ownModel, SPEECH_MODEL, SpeechModelId } from '../../shared/listening';
import { useChuteStore } from '../store/useChuteStore';

const size = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`);

/** The model for listening on this computer: getting it, and taking it away again. */
export const OwnSpeech: React.FC = () => {
  const { settings, listening } = useChuteStore();
  const chosen = ownModel(settings.voiceSttEngine);
  if (!chosen) return null;
  const { models, percent, problem } = listening;
  const language = settings.voiceLanguage ?? 'en-US';
  // Another one is of use too, when this one does not know the language.
  const shown = [...new Set<SpeechModelId>([chosen, ...modelsFor(chosen, language).slice(0, 1)])];
  const fits = modelsFor(chosen, language).some((id) => models[id] === 'ready');
  return (
    <div role="group" aria-label="Listening on this computer" className="space-y-1.5 px-1 text-xs text-slate-300">
      {shown.map((id) => {
        const { name, mb, note } = SPEECH_MODEL[id];
        return (
          <div key={id} className="flex items-center justify-between gap-2">
            <span>
              <span className="font-medium text-slate-200">{name}</span> <span className="text-slate-400">{note}</span>
            </span>
            {models[id] === 'getting' ? (
              <button type="button" className="btn-quiet shrink-0" onClick={() => void window.chute?.listening({ do: 'remove', model: id })}>{`${percent ?? 0}% · Stop`}</button>
            ) : models[id] === 'ready' ? (
              <button type="button" className="btn-quiet shrink-0" onClick={() => void window.chute?.listening({ do: 'remove', model: id })}>{`Remove ${name}`}</button>
            ) : (
              <button type="button" className="btn-quiet shrink-0" disabled={Object.values(models).includes('getting')} onClick={() => void window.chute?.listening({ do: 'get', model: id })}>{`Download ${name}, ${size(mb)}`}</button>
            )}
          </div>
        );
      })}
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
      <p className="text-slate-400">
        {fits
          ? 'What you say is turned into text on this computer. If that ever fails and you have a key for Groq or OpenAI, that one does it, and Chute tells you.'
          : 'Until it is here, what you say goes to Groq or OpenAI if you have a key for one of them.'}
      </p>
    </div>
  );
};
