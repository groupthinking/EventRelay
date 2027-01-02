import { describe, expect, it } from 'vitest';
import { parseStudioCaptionText, planFromStudioCaptions } from '../studio-caption-import';

const answers = {useCase:'Issue labeler',trigger:'Issue opened',tools:['GitHub Actions'],constraints:'Disposable repository',successSignal:'A new issue gains triage'};
const url = 'https://www.youtube.com/watch?v=BQrohJ3PT7I';
describe('Studio supplied captions', () => {
  it('retains source timestamps in a browser-local plan', async () => {
    const complete = await planFromStudioCaptions(url,'3:53\nUse the issues opened event.\n5:50 Add triage.',answers);
    expect(complete.cues.map(c => c.start_s)).toEqual([233,350]);
    expect(complete.answer).toContain('[233s]('+url+'&t=233s)');
    expect(complete.answer).toContain('[350s]('+url+'&t=350s)');
    expect(complete.captionHash).toMatch(/^[a-f0-9]{64}$/);
    expect(complete.note).toContain('not a live extraction');
  });
  it.each(['','Caption only','0:02 First\n0:01 Earlier','0:01\n0:02 Next','0:01 First\n0:01 Repeated'])('rejects malformed text %#', (input) => {
    expect(() => parseStudioCaptionText(input)).toThrow();
  });
  it.each(['https://www.youtube.com.example/watch?v=BQrohJ3PT7I',url+'&v=auJzb1D-fag','http://youtu.be/BQrohJ3PT7I'])('rejects an ambiguous or unsupported URL %#', async (source) => {
    await expect(planFromStudioCaptions(source,'0:01 Cue',answers)).rejects.toThrow('valid YouTube');
  });
  it('rejects oversized UTF-8 input', () => {
    expect(() => parseStudioCaptionText('0:01 '+'界'.repeat(175000))).toThrow('512 KB');
  });
});
