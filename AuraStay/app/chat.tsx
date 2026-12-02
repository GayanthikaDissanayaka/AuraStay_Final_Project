import { router } from 'expo-router';
import { collection, getDocs, query, where } from 'firebase/firestore';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  useWindowDimensions,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { API_URL } from '../constants/api';
import { auth, db } from '../firebase/firebase';

interface Recommendation {
  place_name: string;
  location: string;
  activity: string;
  relevance_score?: number;
  recommendation_probability?: number;
  match_reason?: string;
}

interface Activity {
  activity_id: string;
  activity_name: string;
  location: string;
  activity_category: string;
  rating: number;
  estimated_cost_lkr: number;
  duration_hours: number;
  best_season: string;
}

interface Message {
  id: string;
  text: string;
  sender: 'user' | 'bot';
  timestamp: Date;
  recommendations?: Recommendation[] | null;
  activities?: Activity[] | null;
  mode?: 'tour' | 'hotel';
}



export default function ChatScreen() {
  const [assistantMode, setAssistantMode] = useState<'tour' | 'hotel'>('tour');
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome-1',
      text: "👋 Ayubowan! I'm Aura, your AI Tour Guide & Hotel Assistant for Sri Lanka.\n\nAsk me for custom place recommendations (e.g. \"Recommend places for nature & adventure\") or hotel inquiries!",
      sender: 'bot',
      timestamp: new Date(),
      mode: 'tour',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const { width } = useWindowDimensions();
  const flatListRef = useRef<FlatList>(null);
  const messageIdSequence = useRef(0);
  const nextMessageId = () => String(++messageIdSequence.current);

  React.useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSubscription = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSubscription = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => { showSubscription.remove(); hideSubscription.remove(); };
  }, []);

  const sendBotRequest = async (userText: string) => {
    setLoading(true);
    let bookings: Record<string, unknown>[] = [];
    const user = auth.currentUser;
    if (user) {
      try {
        const snapshot = await getDocs(query(collection(db, 'bookings'), where('userId', '==', user.uid)));
        bookings = snapshot.docs.map((booking) => {
          const data = booking.data();
          return {
            hotelName: data.hotelName || '',
            hotelLocation: data.hotelLocation || data.location || '',
            status: String(data.status || '').trim().toLowerCase(),
            checkIn: data.checkIn || '',
            checkOut: data.checkOut || '',
            bookingId: data.bookingId || booking.id,
          };
        });
      } catch (error) {
        console.log('Could not load guest bookings for AuraStay chat:', error);
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30_000);
    try {
      if (!API_URL) throw new Error('EXPO_PUBLIC_API_URL is missing and Expo did not provide a LAN host address.');
      const response = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userText, bookings }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`AuraStay API returned HTTP ${response.status}: ${errorBody}`);
      }
      const data = await response.json();
      if (typeof data.response !== 'string') throw new Error('AuraStay API response did not include a response string.');
      setMessages((prev) => [...prev, {
        id: nextMessageId(), text: data.response, sender: 'bot', timestamp: new Date(),
        recommendations: data.recommendations || null, activities: (data.activities || null) as Activity[] | null, mode: assistantMode,
      }]);
    } catch (e) {
      console.log('Chat error:', API_URL, e);
      const errorText = __DEV__
        ? `Chat request failed: ${e instanceof Error ? e.message : String(e)}`
        : "Can't reach the AuraStay server. Check your Wi-Fi connection.";
      setMessages((prev) => [...prev, {
        id: nextMessageId(), text: errorText,
        sender: 'bot', timestamp: new Date(), mode: assistantMode,
      }]);
    } finally {
      clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  const handleSendMessage = (textToSend?: string) => {
    const messageText = textToSend || input.trim();
    if (!messageText) return;

    const userMessage: Message = {
      id: nextMessageId(),
      text: messageText,
      sender: 'user',
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    sendBotRequest(messageText);
  };

  const getActivityIcon = (activity: string) => {
    const act = (activity || '').toLowerCase();
    if (act.includes('adventure') || act.includes('hiking')) return '🧗';
    if (act.includes('wildlife') || act.includes('safari')) return '🐆';
    if (act.includes('culture') || act.includes('heritage')) return '🏛️';
    if (act.includes('beach') || act.includes('surf') || act.includes('water sports')) return '🏄';
    if (act.includes('nature')) return '🌿';
    return '📍';
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <View style={styles.botTitleRow}>
            <View style={styles.onlineDot} />
            <Text style={styles.headerTitle}>Aura AI Assistant</Text>
          </View>
          <Text style={styles.headerSubtitle}>
            {assistantMode === 'tour' ? '🌴 Sri Lanka Tour Guide' : '🛎️ Hotel Concierge'}
          </Text>
        </View>

        {/* Mode Toggle Button */}
        <TouchableOpacity
          style={styles.modeToggle}
          onPress={() => setAssistantMode((prev) => (prev === 'tour' ? 'hotel' : 'tour'))}
          accessibilityRole="button"
          accessibilityLabel={assistantMode === 'tour' ? 'Switch to hotel concierge' : 'Switch to tour guide'}
          accessibilityHint="Changes which questions Aura specializes in"
          accessibilityState={{ selected: assistantMode === 'hotel' }}
        >
          <Text style={styles.modeToggleText}>
            {assistantMode === 'tour' ? '🏨 Hotel Mode' : '🌴 Tour Guide'}
          </Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={styles.chatContent}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        {/* Messages List */}
        <FlatList
          ref={flatListRef}
          style={styles.chatMessages}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messageList}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          onContentSizeChange={() =>
            flatListRef.current?.scrollToEnd({ animated: true })
          }
          renderItem={({ item }) => (
            <View
              style={[
                styles.messageRow,
                item.sender === 'user' ? styles.userRow : styles.botRow,
              ]}
            >
              {item.sender === 'bot' && (
                <View style={styles.botAvatar}>
                  <Text style={{ fontSize: 18 }}>🤖</Text>
                </View>
              )}

              <View
                style={[
                  styles.bubble,
                  item.sender === 'user' ? styles.userBubble : styles.botBubble,
                ]}
              >
                <Text
                  style={[
                    styles.messageText,
                    item.sender === 'user'
                      ? styles.userMessageText
                      : styles.botMessageText,
                  ]}
                >
                  {item.text}
                </Text>

                {/* Render ML Place Recommendation Cards */}
                {item.recommendations && item.recommendations.length > 0 && (
                  <View style={styles.recommendationContainer}>
                    <Text style={styles.recommendationHeading}>
                      ✨ Top Recommendations for You:
                    </Text>
                    {item.recommendations.map((rec: Recommendation, index: number) => {
                      const score = rec.relevance_score ?? rec.recommendation_probability ?? 0;
                      const matchPct = Math.round(score * 100);
                      return (
                        <View key={index} style={styles.placeCard}>
                          <View style={styles.placeCardHeader}>
                            <View style={styles.placeTitleRow}>
                              <Text style={styles.activityIcon}>
                                {getActivityIcon(rec.activity)}
                              </Text>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.placeName}>{rec.place_name}</Text>
                                <Text style={styles.placeLocation}>
                                  📍 {rec.location} · {rec.activity}
                                </Text>
                              </View>
                            </View>

                            <View style={styles.matchScoreBadge}>
                              <Text style={styles.matchScoreText}>{matchPct}% Match</Text>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
                {item.activities && item.activities.length > 0 && (
                  <View style={styles.recommendationContainer}>
                    <Text style={styles.recommendationHeading}>Activities to try:</Text>
                    {item.activities.map((activity: Activity) => (
                      <View key={activity.activity_id} style={styles.placeCard}>
                        <View style={styles.placeTitleRow}>
                          <Text style={styles.activityIcon}>{getActivityIcon(activity.activity_category)}</Text>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.placeName}>{activity.activity_name}</Text>
                            <Text style={styles.placeLocation}>{activity.location} - {activity.activity_category}</Text>
                            <Text style={styles.placeLocation}>Rating {activity.rating} | Rs. {Number(activity.estimated_cost_lkr).toLocaleString()} | {activity.duration_hours} hrs</Text>
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </View>
          )}
        />

        {/* Loading Indicator */}
        {loading && (
          <View style={styles.loadingRow}>
            <View style={styles.botAvatar}>
              <Text style={{ fontSize: 16 }}>🤖</Text>
            </View>
            <View style={styles.loadingBubble}>
              <ActivityIndicator size="small" color="#0f766e" />
              <Text style={styles.loadingText}>typing...</Text>
            </View>
          </View>
        )}

        {/* Quick Suggestion Chips */}
        {!keyboardVisible && <View style={styles.chipContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipScroll}
          >
            {[
              '\u{1F3C4} Surfing spots',
              '\u{1F40B} Whale watching',
              '\u{1F97E} Hiking',
              '\u{1F3D6}\u{FE0F} Best beach places',
            ].map((chip, idx) => (
              <TouchableOpacity
                key={idx}
                style={styles.chip}
                onPress={() => handleSendMessage(chip)}
                accessibilityRole="button"
                accessibilityLabel={`Ask Aura: ${chip}`}
                accessibilityHint="Sends this suggested question to the assistant"
              >
                <Text style={styles.chipText}>{chip}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>}

        {/* Input Bar */}
        <View style={styles.inputBar}>
          <TextInput
            style={[styles.textInput, { maxWidth: Math.max(width - 84, 180) }]}
            accessibilityLabel="Message Aura assistant"
            accessibilityHint="Type a question about housekeeping, hotel services, or places to visit"
            accessibilityRole="text"
            value={input}
            onChangeText={setInput}
            autoCapitalize="sentences"
            autoCorrect
            multiline
            textAlignVertical="top"
            blurOnSubmit={false}
            placeholder={
              assistantMode === 'tour'
                ? 'Ask about places to visit in Sri Lanka...'
                : 'Ask about hotel amenities, room service, etc...'
            }
            placeholderTextColor="#64748b"
            selectionColor="#0f766e"
            underlineColorAndroid="transparent"
            returnKeyType="send"
            accessible
            onSubmitEditing={() => handleSendMessage()}
          />
          <TouchableOpacity
            style={[
              styles.sendButton,
              (!input.trim() || loading) && styles.sendButtonDisabled,
            ]}
            onPress={() => handleSendMessage()}
            disabled={!input.trim() || loading}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityHint="Sends your message to Aura"
            accessibilityState={{ disabled: !input.trim() || loading }}
          >
            <Text style={styles.sendIcon}>➤</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  chatContent: {
    flex: 1,
    minHeight: 0,
  },
  chatMessages: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButtonText: {
    fontSize: 20,
    color: '#0f766e',
    fontWeight: '700',
  },
  headerCenter: {
    flex: 1,
    marginLeft: 10,
  },
  botTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10b981',
    marginRight: 6,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#64748b',
  },
  modeToggle: {
    backgroundColor: '#f0fdfa',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ccfbf1',
  },
  modeToggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f766e',
  },
  messageList: {
    padding: 16,
    paddingBottom: 8,
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 14,
    alignItems: 'flex-end',
  },
  userRow: {
    justifyContent: 'flex-end',
  },
  botRow: {
    justifyContent: 'flex-start',
  },
  botAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#ccfbf1',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  bubble: {
    borderRadius: 16,
    padding: 14,
  },
  userBubble: {
    backgroundColor: '#0f766e',
    borderBottomRightRadius: 4,
  },
  botBubble: {
    backgroundColor: '#ffffff',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
  },
  userMessageText: {
    color: '#ffffff',
  },
  botMessageText: {
    color: '#0f172a',
  },
  recommendationContainer: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
  },
  recommendationHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
    marginBottom: 8,
  },
  placeCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  placeCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  placeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  activityIcon: {
    fontSize: 20,
    marginRight: 8,
  },
  placeName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  placeLocation: {
    fontSize: 11,
    color: '#64748b',
  },
  matchScoreBadge: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    marginLeft: 6,
  },
  matchScoreText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803d',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  loadingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    color: '#64748b',
    fontStyle: 'italic',
  },
  chipContainer: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingVertical: 8,
  },
  chipScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  chip: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginRight: 8,
  },
  chipText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '500',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    lineHeight: 21,
    color: '#0f172a',
    maxHeight: 120,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#0f766e',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 10,
  },
  sendButtonDisabled: {
    opacity: 0.4,
  },
  sendIcon: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
});