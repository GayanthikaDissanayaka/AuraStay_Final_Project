import React, { useRef, useState } from 'react';
import { API_URL } from '../constants/api';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface Recommendation {
  place_name: string;
  location: string;
  activity: string;
  recommendation_probability: number;
}

interface Message {
  id: string;
  text: string;
  sender: 'user' | 'bot';
  timestamp: Date;
  recommendations?: Recommendation[] | null;
}

interface ChatbotProps {
  visible: boolean;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
const Chatbot: React.FC<ChatbotProps> = ({ visible, onClose }) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      text: "Hello! I'm your AuraStay AI assistant. I can recommend the best tourism places in Sri Lanka for you, or help with hotel bookings, room service, and more.\n\nTry asking: \"Recommend places to visit\"",
      sender: 'bot',
      timestamp: new Date(),
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  // -------------------------------------------------------------------------
  // Send message to the Flask ML API
  // -------------------------------------------------------------------------
  const fetchBotResponse = async (userMessage: string) => {
    setIsLoading(true);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10_000);
    try {
      if (!API_URL) throw new Error('Set EXPO_PUBLIC_API_URL to the PC LAN address.');
      const response = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }

      const data = await response.json();
      if (typeof data.response !== 'string') throw new Error('AuraStay API response is missing response text.');

      const botMessage: Message = {
        id: (Date.now() + 1).toString(),
        text: data.response,
        sender: 'bot',
        timestamp: new Date(),
        recommendations: data.recommendations || null,
      };

      setMessages(prev => [...prev, botMessage]);
    } catch (error) {
      console.log('AuraStay chat request failed:', error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        text: "Can't reach the AuraStay server. Check your Wi-Fi connection.",
        sender: 'bot',
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      clearTimeout(timeoutId);
      setIsLoading(false);
    }
  };

  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // Send user message
  // -------------------------------------------------------------------------
  const sendMessage = () => {
    if (!inputText.trim() || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      text: inputText,
      sender: 'user',
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMessage]);
    const messageText = inputText;
    setInputText('');

    // Call the API
    fetchBotResponse(messageText);
  };

  // -------------------------------------------------------------------------
  // Render a single recommendation card
  // -------------------------------------------------------------------------
  const renderRecommendationCard = (rec: Recommendation, index: number) => {
    const matchPercent = Math.round(rec.recommendation_probability * 100);

    // Pick emoji based on activity type
    const activityEmoji: { [key: string]: string } = {
      'Adventure': '🏔️',
      'Nature': '🌿',
      'Beach': '🏖️',
      'Wildlife': '🦁',
      'Culture': '🏛️',
      'Food': '🍜',
    };
    const emoji = activityEmoji[rec.activity] || '📍';

    return (
      <View key={index} style={styles.recCard}>
        <View style={styles.recCardHeader}>
          <Text style={styles.recEmoji}>{emoji}</Text>
          <View style={styles.recCardInfo}>
            <Text style={styles.recName}>{rec.place_name}</Text>
            <Text style={styles.recLocation}>📍 {rec.location}</Text>
          </View>
          <View style={styles.recMatchBadge}>
            <Text style={styles.recMatchText}>{matchPercent}%</Text>
          </View>
        </View>
        <View style={styles.recActivityTag}>
          <Text style={styles.recActivityText}>{rec.activity}</Text>
        </View>
      </View>
    );
  };

  // -------------------------------------------------------------------------
  // Render a chat message bubble
  // -------------------------------------------------------------------------
  const renderMessage = ({ item }: { item: Message }) => (
    <View style={[
      styles.messageContainer,
      item.sender === 'user' ? styles.userMessage : styles.botMessage
    ]}>
      <Text style={[
        styles.messageText,
        item.sender === 'user' ? styles.userMessageText : styles.botMessageText
      ]}>
        {item.text}
      </Text>

      {/* Render recommendation cards if present */}
      {item.recommendations && item.recommendations.length > 0 && (
        <View style={styles.recsContainer}>
          {item.recommendations.map((rec, idx) =>
            renderRecommendationCard(rec, idx)
          )}
        </View>
      )}

      <Text style={styles.messageTime}>
        {item.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </Text>
    </View>
  );

  // -------------------------------------------------------------------------
  // Quick question suggestions
  // -------------------------------------------------------------------------
  const quickQuestions = [
    'Recommend places to visit',
    'Best adventure spots',
    'How to book a hotel?',
    'Room service available?',
    'Where to find QR code?',
    'Contact support',
  ];

  // -------------------------------------------------------------------------
  // UI
  // -------------------------------------------------------------------------
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.botAvatar}>🤖</Text>
            <View>
              <Text style={styles.headerTitle}>Aura AI Assistant</Text>
              <Text style={styles.headerStatus}>
                {isLoading ? '⏳ Thinking...' : '🟢 Online'}
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeButton}>
            <Text style={styles.closeButtonText}>✕</Text>
          </TouchableOpacity>
        </View>

        {/* Messages */}
        <FlatList
          ref={flatListRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          data={messages}
          renderItem={renderMessage}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messagesList}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() =>
            flatListRef.current?.scrollToEnd({ animated: true })
          }
        />

        {/* Loading indicator */}
        {isLoading && (
          <View style={styles.typingIndicator}>
            <ActivityIndicator size="small" color="#667eea" />
            <Text style={styles.typingText}>Aura is thinking...</Text>
          </View>
        )}

        {/* Quick questions */}
        <View style={styles.quickQuestionsContainer}>
          <Text style={styles.quickQuestionsTitle}>Quick Questions:</Text>
          <FlatList
            data={quickQuestions}
            horizontal
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.quickQuestionButton}
                accessibilityRole="button"
                accessibilityLabel={`Ask Aura: ${item}`}
                onPress={() => {
                  setInputText(item);
                }}
              >
                <Text style={styles.quickQuestionText}>{item}</Text>
              </TouchableOpacity>
            )}
            keyExtractor={(item) => item}
          />
        </View>

        {/* Input */}
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.input}
            accessibilityLabel="Message Aura assistant"
            accessibilityHint="Type a question, then use Send message"
            placeholder="Ask me anything..."
            placeholderTextColor="#64748b"
            selectionColor="#0f766e"
            underlineColorAndroid="transparent"
            value={inputText}
            onChangeText={setInputText}
            multiline
            editable={!isLoading}
          />
          <TouchableOpacity
            style={[styles.sendButton, isLoading && styles.sendButtonDisabled]}
            onPress={sendMessage}
            disabled={isLoading}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityState={{ disabled: isLoading }}
          >
            <Text style={styles.sendButtonText}>Send</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f7fa',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    paddingTop: 50,
    backgroundColor: '#1e3c72',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  botAvatar: {
    fontSize: 32,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
  },
  headerStatus: {
    fontSize: 12,
    color: '#4ade80',
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonText: {
    fontSize: 18,
    color: 'white',
  },
  messagesList: {
    padding: 16,
  },
  messageContainer: {
    maxWidth: '80%',
    marginBottom: 12,
    padding: 12,
    borderRadius: 16,
  },
  userMessage: {
    alignSelf: 'flex-end',
    backgroundColor: '#667eea',
  },
  botMessage: {
    alignSelf: 'flex-start',
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#e1e5e9',
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
  },
  userMessageText: {
    color: 'white',
  },
  botMessageText: {
    color: '#333',
  },
  messageTime: {
    fontSize: 10,
    color: '#999',
    marginTop: 4,
    alignSelf: 'flex-end',
  },

  // Recommendation cards
  recsContainer: {
    marginTop: 12,
  },
  recCard: {
    backgroundColor: '#f0f4ff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#dde4ff',
  },
  recCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  recEmoji: {
    fontSize: 28,
    marginRight: 10,
  },
  recCardInfo: {
    flex: 1,
  },
  recName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e3c72',
  },
  recLocation: {
    fontSize: 11,
    color: '#666',
    marginTop: 2,
  },
  recMatchBadge: {
    backgroundColor: '#667eea',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  recMatchText: {
    fontSize: 11,
    fontWeight: '700',
    color: 'white',
  },
  recActivityTag: {
    alignSelf: 'flex-start',
    backgroundColor: '#667eea20',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    marginTop: 8,
  },
  recActivityText: {
    fontSize: 11,
    color: '#667eea',
    fontWeight: '600',
  },

  // Typing indicator
  typingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 8,
    gap: 8,
  },
  typingText: {
    fontSize: 13,
    color: '#667eea',
    fontStyle: 'italic',
  },

  // Quick questions
  quickQuestionsContainer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#e1e5e9',
    backgroundColor: 'white',
  },
  quickQuestionsTitle: {
    fontSize: 12,
    color: '#666',
    marginBottom: 8,
  },
  quickQuestionButton: {
    backgroundColor: '#667eea20',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
  },
  quickQuestionText: {
    fontSize: 12,
    color: '#667eea',
  },

  // Input
  inputContainer: {
    flexDirection: 'row',
    padding: 16,
    backgroundColor: 'white',
    borderTopWidth: 1,
    borderTopColor: '#e1e5e9',
    gap: 12,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#e1e5e9',
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    lineHeight: 21,
    color: '#0f172a',
    backgroundColor: '#ffffff',
    textAlignVertical: 'top',
    maxHeight: 120,
  },
  sendButton: {
    backgroundColor: '#667eea',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: '#a0aee8',
  },
  sendButtonText: {
    color: 'white',
    fontWeight: '600',
  },
});

export default Chatbot;