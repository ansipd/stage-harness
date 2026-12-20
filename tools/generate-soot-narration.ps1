$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$out=Join-Path $root 'assets\soot-narration'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$ffprobe="$env:LOCALAPPDATA\RiverPilot\ffmpeg\ffmpeg-master-latest-win64-gpl\bin\ffprobe.exe"
if(-not (Test-Path $ffprobe)){$ffprobe='ffprobe'}
$voice=New-Object -ComObject SAPI.SpVoice
$choice=$voice.GetVoices() | Where-Object {$_.GetDescription() -match 'Zira'} | Select-Object -First 1
if(-not $choice){$choice=$voice.GetVoices('Language=409').Item(0)}
$voice.Voice=$choice
$voice.Rate=2
$voice.Volume=86
$clips=@(
  @{id='01-introduction';phase='intro';from=0;to=3;minimum=2.75;text='The black around your pot is often soot, not something the eggs caused.';title='WHY POT BOTTOMS TURN BLACK';body='Usually soot from combustion, not the eggs.'},
  @{id='02-oxygen';phase='oxygen';from=0;to=2;minimum=4.5;text='When a gas flame does not get enough oxygen, it burns incompletely. You will see more yellow in the flame.';title='OXYGEN-STARVED FLAME';body='Low oxygen means incomplete combustion, and more yellow in the flame.'},
  @{id='03-soot';phase='soot';from=0;to=2;minimum=4.75;text='That makes tiny carbon particles called soot. They rise with the hot gases, land on the hot metal, and form a dark coating underneath.';title='CARBON BECOMES SOOT';body='Carbon particles rise with the hot gases and stick to the metal underneath.'},
  @{id='04-blue-flame';phase='blue';from=0;to=2;minimum=4.5;text='Keep the burner clean and adjust its air supply for a mostly blue flame. Better combustion means less soot. Ventilate the kitchen.';title='FIX THE AIR / FUEL MIX';body='Clean the burner and use a mostly blue flame, with good kitchen ventilation.'},
  @{id='05-clean';phase='clean';from=0;to=2;minimum=4.75;text='Let the pot cool completely. Then use baking-soda paste, a little dish soap, and a soft cloth. Avoid harsh scouring on non-stick coatings.';title='CLEAN IT AFTER IT COOLS';body='Baking-soda paste, dish soap and a soft cloth. Let the pot cool first.'},
  @{id='06-oxide';phase='oxide';from=0;to=2;minimum=4.5;text='Rainbow or straw-colored stains are heat oxides, not soot. If the flame stays yellow and smoky, or you smell gas, stop using it and have the burner checked.';title='NOT EVERY DARK MARK IS SOOT';body='Rainbow stains are heat oxide. Persistent smoky flames or a gas smell need expert attention.'}
)
$angles=@{
  intro=@{position=@(.78,1.80,1.32);target=@(0,1.08,.015);fov=41}
  oxygen=@{position=@(.46,1.64,1.22);target=@(.01,1.09,.017);fov=39}
  soot=@{position=@(.45,1.28,1.25);target=@(0,1.08,.04);fov=40}
  blue=@{position=@(.55,1.6,1.30);target=@(0,1.09,.015);fov=40}
  clean=@{position=@(.45,1.5,1.36);target=@(0,1.09,.02);fov=39}
  oxide=@{position=@(.74,1.60,1.04);target=@(0,1.08,.02);fov=45}
}
$cues=@();$shots=@();$captionSegments=@();$time=0.0
for($i=0;$i -lt $clips.Count;$i++){
  $clip=$clips[$i]
  $path=Join-Path $out ($clip.id+'.wav')
  $stream=New-Object -ComObject SAPI.SpFileStream
  $stream.Open($path,3,$false)
  $voice.AudioOutputStream=$stream
  $null=$voice.Speak($clip.text)
  $stream.Close()
  $voice.AudioOutputStream=$null
  $duration=[double]::Parse((& $ffprobe -v error -select_streams a:0 -show_entries stream=duration -of csv=p=0 -- $path).Trim(),[Globalization.CultureInfo]::InvariantCulture)
  $voiceStart=$time + .16
  $end=[Math]::Max($time+$clip.minimum,$voiceStart+$duration+.76)
  $end=[Math]::Round($end*24)/24
  $angle=$angles[$clip.phase]
  $next=if($i -lt $clips.Count-1){$start=$time;$fromFov=$angle.fov;$toFov=$angle.fov-1}else{$start=$time;$fromFov=$angle.fov;$toFov=$angle.fov}
  $shots += @{id=$clip.phase;fromSec=$time;toSec=$end;from=@{position=$angle.position;target=$angle.target;fov=$fromFov};to=@{position=([double]($angle.position[0]+.035),[double]($angle.position[1]+.024),[double]($angle.position[2]-.065));target=$angle.target;fov=$toFov};easing='smoothstep'}
  $captionSegments += @{from=$time;title=$clip.title;body=$clip.body}
  $cues += @{id=$clip.id;phase=$clip.phase;fromSec=$time;toSec=$end;text=$clip.text;wav=($clip.id+'.wav');duration=$duration;voiceStartSec=$voiceStart;camera=$clip.phase}
  $time=$end
}
$blueStart=$shots[3].fromSec
$cleanStart=$shots[4].fromSec
$scene=[ordered]@{
  schemaVersion=1;name='why-pot-bottom-black';title='Why does a pot bottom turn black while boiling eggs?';seed=3437864;fps=24;durationSec=$time;aspect='9:16';quality='balanced';look='realistic_day';
  modules=@(
    @{id='kitchen-soot';adapter='kitchen-soot';params=@{seed=47;poorEndSec=$blueStart;goodStartSec=$cleanStart;cleanStartSec=$cleanStart}},
    @{id='story-captions';adapter='story-captions';params=@{segments=$captionSegments;footer='3D illustration • soot particles exaggerated for clarity'}}
  );shots=$shots;
  audio=@(@{path='assets/soot-narration/boil-ambience.wav';volume=.12})
}
foreach($cue in $cues){
  $scene.audio += @{path=('assets/soot-narration/'+$cue.wav);volume=.90;startSec=$cue.voiceStartSec}
}
[IO.File]::WriteAllText((Join-Path $root 'scenes\why-pot-bottom-black.json'),($scene|ConvertTo-Json -Depth 12),[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $out 'cues.json'),($cues|ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $out 'transcript.txt'),(($cues | ForEach-Object {"$($_.phase.ToUpper()) [$(($_.voiceStartSec).ToString('0.000'))s]`n$($_.text)"}) -join "`n`n"),[Text.UTF8Encoding]::new($false))
Write-Output "Saved six narration clips, one $time-second scene, shot timings, and transcript."
$voice=$null
