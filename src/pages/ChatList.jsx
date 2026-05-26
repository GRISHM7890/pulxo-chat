import React, { useState, useEffect, useRef } from 'react';
import { Search, Pencil, Loader2, Music, AtSign, Play, Pause, Plus, X, Check, ArrowRight, MessageSquareCode, Shield, Share2, Trash, Zap, Edit3, Trash2 } from 'lucide-react';
import { ref, onValue, update, get, set, push, serverTimestamp } from 'firebase/database';
import { db, auth } from '../firebase';

const ChatList = ({ onOpenChat }) => {
  const [users, setUsers] = useState([]);
  const [currentUserProfile, setCurrentUserProfile] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [playingNoteUid, setPlayingNoteUid] = useState(null);
  const audioRef = useRef(new Audio());
  
  // Note Editor states
  const [showNoteEditor, setShowNoteEditor] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [musicQuery, setMusicQuery] = useState('');
  const [musicResults, setMusicResults] = useState([]);
  const [isSearchingMusic, setIsSearchingMusic] = useState(false);
  const [selectedSong, setSelectedSong] = useState(null);
  const [songStartTime, setSongStartTime] = useState(0); 
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [previewAudio, setPreviewAudio] = useState(new Audio());

  // Note Detail states
  const [selectedNoteUser, setSelectedNoteUser] = useState(null);
  const [replies, setReplies] = useState({}); // { noteOwnerUid: [replies] }
  const [replyingToUid, setReplyingToUid] = useState(null); 

  useEffect(() => {
    if (!auth.currentUser) return;
    
    // Fetch Current User Profile
    const myRef = ref(db, `users/${auth.currentUser.uid}`);
    const unsubscribeMe = onValue(myRef, (snap) => {
      if (snap.exists()) {
        const data = snap.val();
        setCurrentUserProfile(data);
        if (!showNoteEditor) {
          setNoteText(data.note || '');
          setSelectedSong(data.song || null);
          setSongStartTime(data.song?.startTime || 0);
        }
      }
    });

    // Fetch Other Users
    const usersRef = ref(db, 'users');
    const unsubscribeOthers = onValue(usersRef, (snapshot) => {
      setLoading(false);
      if (snapshot.exists()) {
        const data = snapshot.val();
        const usersList = Object.keys(data)
          .map(uid => ({ uid, ...data[uid] }))
          .filter(u => u.uid !== auth.currentUser.uid);
        setUsers(usersList);
      } else {
        setUsers([]);
      }
    });

    // Fetch All Note Replies
    const repliesRef = ref(db, 'note_replies');
    const unsubscribeReplies = onValue(repliesRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.val();
        const formattedReplies = {};
        Object.keys(data).forEach(ownerUid => {
          formattedReplies[ownerUid] = Object.keys(data[ownerUid]).map(rid => ({
            id: rid,
            ...data[ownerUid][rid]
          }));
        });
        setReplies(formattedReplies);
      } else {
        setReplies({});
      }
    });

    return () => {
      unsubscribeMe();
      unsubscribeOthers();
      unsubscribeReplies();
      audioRef.current.pause();
      previewAudio.pause();
    };
  }, [showNoteEditor]);

  const handleDeleteNote = async () => {
    if (!auth.currentUser) return;
    try {
      await update(ref(db, `users/${auth.currentUser.uid}`), {
        note: null,
        song: null
      });
      setSelectedNoteUser(null);
    } catch (err) {
      console.error("Delete Note Error:", err);
    }
  };

  const handlePlayNote = (e, user) => {
    e.stopPropagation();
    
    // Always open the detail overlay
    setSelectedNoteUser(user);
    
    const songUrl = user.song?.previewUrl;
    const start = user.song?.startTime || 0;

    if (!songUrl) return;

    if (playingNoteUid === user.uid) {
      audioRef.current.pause();
      setPlayingNoteUid(null);
    } else {
      audioRef.current.src = songUrl;
      audioRef.current.currentTime = start;
      audioRef.current.play();
      setPlayingNoteUid(user.uid);
      audioRef.current.onended = () => setPlayingNoteUid(null);
    }
  };

  const searchMusic = async () => {
    if (!musicQuery.trim()) return;
    setIsSearchingMusic(true);
    try {
      const resp = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(musicQuery)}&entity=song&limit=5`);
      const data = await resp.json();
      setMusicResults(data.results || []);
    } catch (err) {
      console.error("Music search failed", err);
    } finally {
      setIsSearchingMusic(false);
    }
  };

  const safeFormatTime = (ts) => {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  };

  const togglePreview = (url) => {
    if (previewAudio.src === url) {
      if (previewAudio.paused) {
        previewAudio.currentTime = songStartTime;
        previewAudio.play();
      } else previewAudio.pause();
    } else {
      previewAudio.pause();
      previewAudio.src = url;
      previewAudio.currentTime = songStartTime;
      previewAudio.play();
    }
    setMusicResults([...musicResults]);
  };

  const handleStartTimeChange = (val) => {
    setSongStartTime(val);
    if (previewAudio.src && !previewAudio.paused) {
      previewAudio.currentTime = val;
    }
  };

  const saveNote = async () => {
    if (!auth.currentUser) return;
    setIsSavingNote(true);
    try {
      const songData = selectedSong ? { ...selectedSong, startTime: songStartTime } : null;
      
      if (replyingToUid) {
        // Handle Reply
        await handleReplyToNote(replyingToUid, songData);
      } else {
        // Handle New/Edit Note
        await update(ref(db, `users/${auth.currentUser.uid}`), {
          note: noteText.trim(),
          song: songData
        });
      }
      
      setShowNoteEditor(false);
      setReplyingToUid(null);
      previewAudio.pause();
    } catch (err) {
      console.error("Save note failed", err);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleReplyToNote = async (ownerUid, replySong) => {
    if (!auth.currentUser) return;
    const replyRef = ref(db, `note_replies/${ownerUid}`);
    await push(replyRef, {
      uid: auth.currentUser.uid,
      displayName: currentUserProfile?.displayName || 'User',
      username: currentUserProfile?.username || 'user',
      pfpUrl: currentUserProfile?.pfpUrl || '',
      song: replySong,
      timestamp: serverTimestamp()
    });
    setSelectedNoteUser(null);
  };

  const filteredUsers = users.filter(u => 
    u.displayName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.username?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const usersWithNotes = users.filter(u => (u.note && u.note.trim().length > 0) || u.song);
  const myAvatarLetter = currentUserProfile?.displayName?.charAt(0).toUpperCase() || '?';

  return (
    <div className="animate-fade-in" style={{ height: '100%', display: 'flex', flexDirection: 'column', position: 'relative', background: 'var(--bg-primary)' }}>
      
      {/* Note Editor Modal */}
      {showNoteEditor && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 1100, background: 'var(--bg-primary)', display: 'flex', flexDirection: 'column', padding: '24px 20px', animation: 'slide-up 0.3s cubic-bezier(0.4, 0, 0.2, 1)' }}>
           <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
              <button onClick={() => { setShowNoteEditor(false); setReplyingToUid(null); previewAudio.pause(); }} style={{ padding: '8px', background: 'var(--bg-glass)', borderRadius: '50%' }}><X size={24} /></button>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 800 }}>{replyingToUid ? 'Reply with Song' : 'Share a Note'}</h2>
              <button onClick={saveNote} disabled={isSavingNote} style={{ padding: '10px 24px', background: 'var(--accent-gradient)', borderRadius: '24px', color: 'white', fontWeight: 700, fontSize: '0.9rem', boxShadow: '0 4px 15px rgba(34, 197, 94, 0.4)' }}>
                {isSavingNote ? <Loader2 className="animate-spin" size={18} /> : (replyingToUid ? 'Reply' : 'Share')}
              </button>
           </header>

           <div className="glass-panel" style={{ padding: '24px', borderRadius: '32px', display: 'flex', flexDirection: 'column', gap: '24px', flex: 1, overflowY: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
                 <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'var(--accent-gradient)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.6rem', fontWeight: 800, color: 'white', border: '2px solid var(--border-glass)' }}>
                    {currentUserProfile?.pfpUrl ? <img src={currentUserProfile.pfpUrl} style={{width:'100%', height:'100%', objectFit:'cover'}} alt="" /> : myAvatarLetter}
                 </div>
                 <div style={{ flex: 1 }}>
                    <textarea 
                      placeholder="Share a thought..." 
                      value={noteText} 
                      onChange={e => setNoteText(e.target.value)}
                      style={{ width: '100%', background: 'transparent', border: 'none', color: 'white', fontSize: '1.2rem', fontWeight: 500, resize: 'none', outline: 'none', minHeight: '80px' }} 
                    />
                 </div>
              </div>

              <div style={{ borderTop: '1px solid var(--border-glass)', paddingTop: '24px' }}>
                 <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                    <div style={{ padding: '8px', background: 'rgba(217, 70, 239, 0.1)', borderRadius: '12px' }}>
                      <Music size={20} color="var(--accent-color)" />
                    </div>
                    <span style={{ fontWeight: 800, fontSize: '1rem' }}>Choose a Stanza</span>
                 </div>
                 
                 <div style={{ position: 'relative', marginBottom: '20px' }}>
                    <Search size={18} style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)', opacity: 0.5 }} />
                    <input 
                      type="text" 
                      placeholder="Search songs..." 
                      value={musicQuery}
                      onChange={e => setMusicQuery(e.target.value)}
                      onKeyPress={e => e.key === 'Enter' && searchMusic()}
                      style={{ width: '100%', padding: '16px 14px 16px 52px', background: 'rgba(255,255,255,0.05)', borderRadius: '20px', color: 'white', border: '1px solid var(--border-glass)' }} 
                    />
                 </div>

                 {musicResults.length > 0 && !selectedSong && (
                   <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {musicResults.map(song => (
                        <div key={song.trackId} onClick={() => { setSelectedSong({ title: song.trackName, artist: song.artistName, previewUrl: song.previewUrl, artwork: song.artworkUrl100 }); setSongStartTime(0); }} style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '14px', borderRadius: '20px', background: 'rgba(255,255,255,0.02)', border: '1px solid transparent', cursor: 'pointer', transition: '0.2s' }} onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'} onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.02)'}>
                           <img src={song.artworkUrl60} style={{ width: '48px', height: '48px', borderRadius: '12px' }} alt="" />
                           <div style={{ flex: 1, minWidth: 0 }}>
                             <p style={{ fontWeight: 700, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{song.trackName}</p>
                             <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{song.artistName}</p>
                           </div>
                           <button onClick={(e) => { e.stopPropagation(); togglePreview(song.previewUrl); }} style={{ width: '36px', height: '36px', borderRadius: '50%', background: 'var(--accent-gradient)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(0,0,0,0.3)' }}>
                              {previewAudio.src === song.previewUrl && !previewAudio.paused ? <Pause size={18} fill="white" /> : <Play size={18} fill="white" />}
                           </button>
                        </div>
                      ))}
                   </div>
                 )}

                 {selectedSong && (
                   <div className="animate-scale-in" style={{ padding: '20px', background: 'rgba(255,255,255,0.03)', borderRadius: '24px', border: '1px solid var(--border-glass)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '24px' }}>
                        <img src={selectedSong.artwork} style={{ width: '64px', height: '64px', borderRadius: '14px', boxShadow: '0 8px 20px rgba(0,0,0,0.4)' }} alt="" />
                        <div style={{ flex: 1 }}>
                          <p style={{ fontWeight: 800, fontSize: '1.1rem' }}>{selectedSong.title}</p>
                          <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{selectedSong.artist}</p>
                        </div>
                        <button onClick={() => setSelectedSong(null)} style={{ color: '#ef4444', padding: '8px', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '50%' }}><X size={20} /></button>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                         <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 600, color: 'var(--accent-color)' }}>
                            <span>Select Stanza</span>
                            <span>{Math.floor(songStartTime)}s / 30s</span>
                         </div>
                         <input 
                           type="range" min="0" max="25" step="1" 
                           value={songStartTime} 
                           onChange={e => handleStartTimeChange(parseInt(e.target.value))}
                           style={{ width: '100%', accentColor: 'var(--accent-color)', height: '6px', cursor: 'pointer' }}
                         />
                         <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textAlign: 'center', opacity: 0.6 }}>Drag to select the starting point of your 30s preview</p>
                      </div>
                   </div>
                 )}
              </div>
           </div>
        </div>
      )}

      {/* Note Detail Overlay */}
      {selectedNoteUser && (
        <div onClick={() => setSelectedNoteUser(null)} style={{ position: 'absolute', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(10px)', display: 'flex', alignItems: 'flex-end', animation: 'fade-in 0.3s ease' }}>
           <div onClick={e => e.stopPropagation()} style={{ width: '100%', background: 'var(--bg-primary)', borderTopLeftRadius: '32px', borderTopRightRadius: '32px', padding: '32px 24px', animation: 'slide-up 0.3s cubic-bezier(0.4, 0, 0.2, 1)', maxHeight: '85vh', overflowY: 'auto' }}>
              <div style={{ width: '40px', height: '4px', background: 'var(--border-glass)', borderRadius: '2px', margin: '0 auto 24px' }} />
              
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '24px' }}>
                 <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'var(--accent-gradient)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem', fontWeight: 800, color: 'white', border: '2px solid var(--accent-color)', flexShrink: 0 }}>
                    {selectedNoteUser.pfpUrl ? <img src={selectedNoteUser.pfpUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : (selectedNoteUser.displayName?.charAt(0) || 'A')}
                 </div>
                 <div>
                    <h2 style={{ fontWeight: 800, fontSize: '1.2rem' }}>{selectedNoteUser.displayName || 'Agent'}</h2>
                    <p style={{ color: 'var(--accent-color)', fontWeight: 700 }}>@{selectedNoteUser.username || 'user'}</p>
                 </div>
              </div>

              <div className="glass-panel" style={{ padding: '24px', borderRadius: '24px', marginBottom: '32px', background: 'rgba(255,255,255,0.02)' }}>
                 <p style={{ fontSize: '1.3rem', fontWeight: 500, marginBottom: '24px', fontStyle: selectedNoteUser.note ? 'normal' : 'italic', color: selectedNoteUser.note ? 'white' : 'var(--text-secondary)' }}>
                    {selectedNoteUser.note || "Just vibing to music..."}
                 </p>
                 
                 {selectedNoteUser.song && (
                   <div style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '16px', background: 'var(--accent-gradient)', borderRadius: '20px', boxShadow: '0 10px 30px rgba(34, 197, 94, 0.3)' }}>
                      <img src={selectedNoteUser.song.artwork || selectedNoteUser.song.artworkUrl100} style={{ width: '60px', height: '60px', borderRadius: '12px', objectFit: 'cover' }} alt="" />
                      <div style={{ flex: 1 }}>
                         <p style={{ fontWeight: 800, color: 'white' }}>{selectedNoteUser.song.title}</p>
                         <p style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.8)' }}>{selectedNoteUser.song.artist}</p>
                      </div>
                      <button onClick={(e) => handlePlayNote(e, selectedNoteUser)} style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}>
                         {playingNoteUid === selectedNoteUser.uid ? <Pause size={24} fill="white" /> : <Play size={24} fill="white" />}
                      </button>
                   </div>
                 )}
              </div>

              <div style={{ marginBottom: '24px' }}>
                 <h3 style={{ fontSize: '0.85rem', fontWeight: 900, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.15em', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Zap size={14} fill="var(--accent-color)" color="var(--accent-color)" /> INTEL REPLIES
                 </h3>
                 <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {replies[selectedNoteUser.uid]?.map(reply => (
                      <div key={reply.id} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                         <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--accent-gradient)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', fontWeight: 800, color: 'white', flexShrink: 0 }}>
                            {reply.pfpUrl ? <img src={reply.pfpUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : (reply.displayName?.charAt(0) || reply.username?.charAt(0) || 'A')}
                         </div>
                         <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                               <span style={{ fontWeight: 700, fontSize: '0.85rem' }}>{reply.username || 'agent'}</span>
                               <span style={{ fontSize: '0.7rem', opacity: 0.5 }}>• {safeFormatTime(reply.timestamp)}</span>
                            </div>
                            <div style={{ marginTop: '4px', padding: '10px 14px', background: 'rgba(255,255,255,0.05)', borderRadius: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                               {reply.song && <Music size={14} color="var(--accent-color)" />}
                               <span style={{ fontSize: '0.85rem' }}>{reply.song ? <span>shared <b>{reply.song.title}</b></span> : (reply.note || 'Hey!')}</span>
                            </div>
                         </div>
                      </div>
                    )) || <p style={{ textAlign: 'center', opacity: 0.4, padding: '20px' }}>Be the first to reply with a song!</p>}
                 </div>
              </div>

              {/* Action Buttons: Reply or Delete/Update */}
              {selectedNoteUser.uid === auth.currentUser.uid ? (
                <div style={{ display: 'flex', gap: '12px', marginTop: 'auto' }}>
                  <button 
                    onClick={() => { setShowNoteEditor(true); setSelectedNoteUser(null); }}
                    style={{ flex: 1, padding: '16px', borderRadius: '24px', background: 'rgba(255,255,255,0.1)', border: '1px solid var(--border-glass)', color: 'white', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                  >
                    <Pencil size={18} /> Update Note
                  </button>
                  <button 
                    onClick={handleDeleteNote}
                    style={{ flex: 1, padding: '16px', borderRadius: '24px', background: 'rgba(239, 68, 68, 0.2)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#f87171', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                  >
                    <Trash size={18} /> Delete
                  </button>
                </div>
              ) : (
                <button 
                  onClick={() => { setReplyingToUid(selectedNoteUser.uid); setShowNoteEditor(true); setSelectedNoteUser(null); }}
                  style={{ width: '100%', padding: '18px', background: 'var(--accent-gradient)', borderRadius: '24px', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', color: 'white', boxShadow: '0 10px 25px rgba(34, 197, 94, 0.4)' }}
                >
                  <Plus size={24} /> Reply with a Song
                </button>
              )}
           </div>
        </div>
      )}

      <header style={{ padding: '24px 20px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 900, letterSpacing: '0.15em', background: 'linear-gradient(to right, #fff, rgba(255,255,255,0.7))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>REGISTRY</h1>
        <button style={{ 
          width: '44px', height: '44px', borderRadius: '50%', 
          background: 'var(--bg-glass)', border: '1px solid var(--border-glass)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
        }}>
          <Pencil size={20} color="var(--text-primary)" />
        </button>
      </header>

      {/* Killer Notes Section */}
      <div style={{ marginBottom: '24px' }}>
          <div style={{ padding: '0 20px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
             <span style={{ fontSize: '0.8rem', fontWeight: 900, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.15em' }}>INTEL FEED</span>
             <div style={{ width: '40px', height: '2px', background: 'var(--accent-gradient)', borderRadius: '1px' }} />
          </div>
          
          <div style={{ 
            padding: '16px 20px 32px', display: 'flex', gap: '28px', overflowX: 'auto', 
            WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', minHeight: '140px' 
          }}>
              
              {/* Current User "Your Note" */}
              <div onClick={() => setShowNoteEditor(true)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', minWidth: '84px', cursor: 'pointer', transition: 'all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)' }}>
                <div style={{ position: 'relative' }}>
                  <div style={{ width: '76px', height: '76px', borderRadius: '50%', padding: '3px', background: 'var(--border-glass)' }}>
                    <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'var(--bg-primary)', padding: '2px' }}>
                      <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'var(--bg-secondary)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', color: 'white', opacity: 0.8 }}>
                        {currentUserProfile?.pfpUrl ? <img src={currentUserProfile.pfpUrl} alt="Note" style={{width:'100%', height:'100%', objectFit:'cover'}} /> : myAvatarLetter}
                      </div>
                    </div>
                  </div>
                  <div style={{ position: 'absolute', bottom: '2px', right: '2px', width: '24px', height: '24px', borderRadius: '50%', background: 'var(--accent-gradient)', border: '3px solid var(--bg-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(34, 197, 94, 0.4)' }}>
                    <Plus size={14} color="white" />
                  </div>
                  
                  {/* My Current Note Bubble */}
                  {(currentUserProfile?.note || currentUserProfile?.song) && (
                    <div 
                      onClick={(e) => { e.stopPropagation(); setSelectedNoteUser({...currentUserProfile, uid: auth.currentUser.uid}); }}
                      style={{ 
                        position: 'absolute', top: '-22px', left: '50%', transform: 'translateX(-50%)',
                        background: 'rgba(255, 255, 255, 0.22)', backdropFilter: 'blur(16px)', border: '1.5px solid rgba(255,255,255,0.2)',
                        padding: '6px 16px', borderRadius: '20px', fontSize: '0.85rem', whiteSpace: 'nowrap',
                        maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', color: 'white',
                        boxShadow: '0 12px 35px rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', gap: '8px',
                        zIndex: 10, borderBottom: '2.5px solid var(--accent-color)'
                      }}
                    >
                      {currentUserProfile.song ? (playingNoteUid === auth.currentUser.uid ? <Pause size={14} fill="white" /> : <Music size={14} color="var(--accent-color)" />) : <AtSign size={14} color="var(--accent-color)" />}
                      <span style={{ fontWeight: 800 }}>{currentUserProfile.note || currentUserProfile.song?.title}</span>
                    </div>
                  )}
                </div>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 700 }}>Your Note</span>
              </div>

              {usersWithNotes.map(user => (
                <div key={user.uid} onClick={() => setSelectedNoteUser(user)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', minWidth: '84px', cursor: 'pointer', transition: 'all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)' }} onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-5px)'} onMouseLeave={e => e.currentTarget.style.transform = 'translateY(0)'}>
                  <div style={{ position: 'relative' }}>
                    <div style={{ 
                      width: '76px', height: '76px', borderRadius: '50%', padding: '3px',
                      background: playingNoteUid === user.uid ? 'var(--accent-gradient)' : 'var(--border-glass)',
                      boxShadow: playingNoteUid === user.uid ? '0 0 25px var(--accent-color)' : 'none'
                    }}>
                      <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'var(--bg-primary)', padding: '2px' }}>
                        <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'var(--accent-gradient)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', color: 'white' }}>
                          {user.pfpUrl ? <img src={user.pfpUrl} alt="Note" style={{width:'100%', height:'100%', objectFit:'cover'}} /> : (user.displayName?.charAt(0) || '?')}
                        </div>
                      </div>
                    </div>
                    
                    {/* Online Status Dot */}
                    {user.status === 'online' && (
                      <div style={{ 
                        position: 'absolute', bottom: '2px', right: '4px', width: '18px', height: '18px', 
                        borderRadius: '50%', background: '#34d399', border: '3px solid var(--bg-primary)',
                        boxShadow: '0 0 15px rgba(52, 211, 153, 0.6)', zIndex: 1
                      }} />
                    )}
                    
                    {/* Note Bubble */}
                    <div 
                      onClick={(e) => { e.stopPropagation(); handlePlayNote(e, user); }}
                      style={{ 
                        position: 'absolute', top: '-18px', left: '50%', transform: 'translateX(-50%)',
                        background: 'rgba(255, 255, 255, 0.18)', backdropFilter: 'blur(16px)', border: '1.5px solid rgba(255,255,255,0.1)',
                        padding: '5px 14px', borderRadius: '18px', fontSize: '0.8rem', whiteSpace: 'nowrap',
                        maxWidth: '130px', overflow: 'hidden', textOverflow: 'ellipsis', color: 'white',
                        boxShadow: '0 10px 30px rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', gap: '8px',
                        zIndex: 10
                      }}
                    >
                      {user.song ? (playingNoteUid === user.uid ? <Pause size={12} fill="white" /> : <Music size={12} color="var(--accent-color)" />) : <AtSign size={12} color="var(--accent-color)" />}
                      <span style={{ fontWeight: 700 }}>{user.note || user.song?.title || 'Hey!'}</span>
                    </div>

                    {/* Reply Stack indicator */}
                    {replies[user.uid] && (
                      <div style={{ position: 'absolute', top: '10px', right: '-10px', width: '22px', height: '22px', borderRadius: '50%', background: 'var(--accent-color)', border: '2px solid var(--bg-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.65rem', fontWeight: 900, color: 'white', zIndex: 11 }}>
                        {replies[user.uid].length}
                      </div>
                    )}
                  </div>
                  <span style={{ fontSize: '0.85rem', color: playingNoteUid === user.uid ? 'var(--accent-color)' : 'var(--text-secondary)', fontWeight: 800, maxWidth: '84px', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'center' }}>
                    {user.username || (user.displayName ? user.displayName.split(' ')[0] : 'Agent')}
                  </span>
                </div>
              ))}
          </div>
      </div>

      <div style={{ padding: '0 20px', marginBottom: '16px' }}>
        <div style={{ 
          display: 'flex', alignItems: 'center', background: 'rgba(255,255,255,0.03)', 
          padding: '16px 20px', borderRadius: '24px', gap: '14px',
          border: '1px solid var(--border-glass)', boxShadow: 'inset 0 2px 10px rgba(0,0,0,0.2)'
        }}>
          <Search size={20} color="var(--accent-color)" style={{ opacity: 0.8 }} />
          <input 
            type="text" 
            placeholder="Search creators..." 
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{ width: '100%', fontSize: '1rem', background: 'transparent', outline: 'none', color: 'white', fontWeight: 500 }}
          />
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 100px' }}>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
            <Loader2 className="animate-spin" color="var(--accent-color)" size={32} />
          </div>
         ) : filteredUsers.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '80px 40px', color: 'var(--text-secondary)' }}>
            <Search size={48} style={{ opacity: 0.1, marginBottom: '16px' }} />
            <p style={{ fontWeight: 600 }}>No users found for "{searchQuery}"</p>
          </div>
         ) : filteredUsers.map(user => {
          const avatarLetter = user.displayName ? user.displayName.charAt(0).toUpperCase() : '?';
          
          return (
            <div 
              key={user.uid}
              onClick={() => onOpenChat(user)}
              style={{
                display: 'flex', alignItems: 'center', padding: '14px 16px', 
                borderRadius: '24px', cursor: 'pointer', transition: 'all 0.2s ease',
                marginBottom: '6px', background: 'rgba(255,255,255,0.01)'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.04)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.01)'}
            >
              <div style={{ position: 'relative', marginRight: '18px', flexShrink: 0 }}>
                <div style={{
                  width: '64px', height: '64px', borderRadius: '50%',
                  background: 'var(--accent-gradient)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '1.5rem', fontWeight: 800, color: 'white',
                  overflow: 'hidden',
                  border: '2px solid var(--border-glass)', boxShadow: '0 6px 16px rgba(0,0,0,0.3)'
                }}>
                  {user.pfpUrl ? <img src={user.pfpUrl} alt="Avatar" style={{width:'100%', height:'100%', objectFit:'cover'}} /> : avatarLetter}
                </div>
                {user.status === 'online' && (
                  <div style={{ 
                    position: 'absolute', bottom: '0', right: '0', width: '18px', height: '18px', 
                    borderRadius: '50%', background: '#34d399', border: '3px solid var(--bg-primary)',
                    boxShadow: '0 0 20px rgba(52, 211, 153, 0.7)'
                  }} />
                )}
              </div>
              
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                  <h3 style={{ fontWeight: 800, fontSize: '1.1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', letterSpacing: '-0.01em' }}>
                    {user.displayName}
                  </h3>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <p style={{ 
                    color: 'var(--accent-color)', 
                    fontSize: '0.9rem', fontWeight: 700
                  }}>
                    @{user.username || 'user'}
                  </p>
                  {user.song && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--text-secondary)', fontSize: '0.8rem', background: 'rgba(255,255,255,0.05)', padding: '2px 8px', borderRadius: '8px' }}>
                      <Music size={12} color="var(--accent-color)" /> <span style={{ opacity: 0.8, fontWeight: 600 }}>{user.song.title}</span>
                    </div>
                  )}
                </div>
                
                {/* Unread Message Count Badge */}
                {currentUserProfile?.unread_counts?.[user.uid]?.count > 0 && (
                  <div className="animate-pop-in" style={{ marginTop: '8px', display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '6px 14px', background: 'var(--accent-gradient)', borderRadius: '12px', boxShadow: '0 4px 15px rgba(34, 197, 94, 0.4)' }}>
                    <MessageSquareCode size={14} color="white" fill="white" />
                    <span style={{ fontSize: '0.85rem', fontWeight: 900, color: 'white' }}>
                      {currentUserProfile.unread_counts[user.uid].count} SECURE MESSAGE{currentUserProfile.unread_counts[user.uid].count > 1 ? 'S' : ''}
                    </span>
                  </div>
                )}
              </div>

              <div style={{ opacity: 0.3 }}>
                 <ArrowRight size={20} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ChatList;
