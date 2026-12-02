import { router } from 'expo-router';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { db, ensureSignedIn, toMillis } from '../firebase/firebase';
import { reportWriteError } from '../utils/authErrors';
import { showAlert } from '../utils/alert';
import { getCurrentStay } from '../utils/currentStay';

interface GuestReview {
  id: string;
  guestName: string;
  hotelName: string;
  rating: number;
  comment: string;
  createdAt?: unknown;
}

const formatReviewDate = (value: unknown) => {
  if (!value) return '';
  const date =
    typeof (value as { toDate?: () => Date }).toDate === 'function'
      ? (value as { toDate: () => Date }).toDate()
      : new Date(value as string | number | Date);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
};

export default function FeedbackScreen() {
  const [guestName, setGuestName] = useState('Guest');
  const [hotelId, setHotelId] = useState('');
  const [hotelName, setHotelName] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviews, setReviews] = useState<GuestReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [reviewsError, setReviewsError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let unsubscribeReviews: (() => void) | undefined;

    const loadFeedback = async () => {
    try {
      const user = await ensureSignedIn();
      if (cancelled) return;

      const [stay, userSnapshot] = await Promise.all([
        getCurrentStay(user.uid),
        getDoc(doc(db, 'users', user.uid)),
      ]);
      if (cancelled) return;

      const profile = userSnapshot.exists() ? userSnapshot.data() : {};
      setGuestName(profile.name || profile.fullName || stay?.guestName || user.displayName || 'Guest');
      setHotelId(stay?.hotelId || '');
      setHotelName(stay?.hotelName || '');
      setRoomNumber(stay?.roomNumber || '');

      unsubscribeReviews = onSnapshot(
        query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(50)),
        (snapshot) => {
          const recentReviews = snapshot.docs
            .map((reviewDoc) => {
              const data = reviewDoc.data();
              return {
                id: reviewDoc.id,
                guestName: String(data.guestName || 'Guest'),
                hotelName: String(data.hotelName || ''),
                rating: Math.min(5, Math.max(1, Number(data.rating) || 0)),
                comment: String(data.comment || data.review || data.feedback || ''),
                createdAt: data.createdAt,
              };
            })
            .filter((review) => review.rating > 0 && review.comment)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setReviews(recentReviews);
          setReviewsError('');
          setLoadingReviews(false);
        },
        (error) => {
          console.error('Could not load guest reviews:', error);
          setReviewsError('Could not load reviews. Please check your connection and try again.');
          setLoadingReviews(false);
        }
      );
    } catch (error) {
      console.error('Could not initialize guest feedback:', error);
      if (!cancelled) {
        setReviewsError('Could not load reviews. Please check your connection and try again.');
        setLoadingReviews(false);
      }
    }
    };
    void loadFeedback();

    return () => {
    cancelled = true;
    unsubscribeReviews?.();
    };
  }, []);

  const handleSubmitReview = async () => {
    const reviewText = comment.trim();
    if (!reviewText) {
      showAlert('Feedback required', 'Please write a comment before submitting your review.');
      return;
    }

    setSubmitting(true);
    try {
      const user = await ensureSignedIn();
      await addDoc(collection(db, 'reviews'), {
        rating,
        comment: reviewText,
        guestName,
        guestId: user.uid,
        hotelId,
        hotelName,
        roomNumber,
        createdAt: serverTimestamp(),
        source: 'mobile',
      });
      setComment('');
      setRating(5);
      showAlert('Thank you!', 'Your feedback has been submitted.');
    } catch (error) {
      reportWriteError(error, 'Unable to submit your review. Please try again.', '/feedback');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>‹</Text>
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>Feedback & Reviews</Text>
          <Text style={styles.headerSubtitle}>Help us make your next stay even better</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>Rate your experience</Text>
          {hotelName ? <Text style={styles.hotelName}>{hotelName}</Text> : null}
          <View style={styles.ratingRow} accessibilityRole="radiogroup" accessibilityLabel="Rating">
            {[1, 2, 3, 4, 5].map((value) => (
              <TouchableOpacity
                key={value}
                style={styles.starButton}
                onPress={() => setRating(value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: rating === value }}
                accessibilityLabel={`${value} ${value === 1 ? 'star' : 'stars'}`}
              >
                <Text style={[styles.star, value <= rating && styles.selectedStar]}>★</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.ratingCaption}>{rating} out of 5 stars</Text>
          <Text style={styles.inputLabel}>Your review</Text>
          <TextInput
            style={styles.commentInput}
            value={comment}
            onChangeText={setComment}
            placeholder="Tell us what went well or what we can improve..."
            multiline
            maxLength={1000}
            textAlignVertical="top"
          />
          <Text style={styles.characterCount}>{comment.length}/1000</Text>
          <TouchableOpacity
            style={[styles.submitButton, submitting && styles.disabledButton]}
            onPress={handleSubmitReview}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.submitButtonText}>Submit Review</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.reviewsHeading}>
          <Text style={styles.sectionTitle}>Recent guest reviews</Text>
          <Text style={styles.reviewCount}>{reviews.length}</Text>
        </View>
        {loadingReviews ? (
          <ActivityIndicator size="large" color="#0f766e" style={styles.loading} />
        ) : reviewsError ? (
          <Text style={styles.messageText}>{reviewsError}</Text>
        ) : reviews.length === 0 ? (
          <Text style={styles.messageText}>No guest reviews yet. Be the first to share your experience.</Text>
        ) : (
          reviews.map((review) => (
            <View key={review.id} style={styles.reviewCard}>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewAuthorBlock}>
                  <Text style={styles.reviewAuthor}>{review.guestName}</Text>
                  {review.hotelName ? <Text style={styles.reviewHotel}>{review.hotelName}</Text> : null}
                </View>
                <Text style={styles.reviewDate}>{formatReviewDate(review.createdAt)}</Text>
              </View>
              <Text style={styles.reviewRating}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</Text>
              <Text style={styles.reviewComment}>{review.comment}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    color: '#0f766e',
    fontSize: 30,
    lineHeight: 34,
  },
  headerText: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    color: '#0f172a',
    fontSize: 18,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#64748b',
    fontSize: 12,
    marginTop: 2,
  },
  content: {
    padding: 16,
    paddingBottom: 36,
  },
  formCard: {
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    marginBottom: 24,
  },
  sectionTitle: {
    color: '#0f172a',
    fontSize: 18,
    fontWeight: '700',
  },
  hotelName: {
    color: '#64748b',
    fontSize: 13,
    marginTop: 4,
  },
  ratingRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 10,
  },
  starButton: {
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  star: {
    color: '#cbd5e1',
    fontSize: 36,
  },
  selectedStar: {
    color: '#f59e0b',
  },
  ratingCaption: {
    color: '#64748b',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 18,
  },
  inputLabel: {
    color: '#334155',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  commentInput: {
    minHeight: 110,
    backgroundColor: '#f8fafc',
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    color: '#0f172a',
    fontSize: 14,
  },
  characterCount: {
    color: '#94a3b8',
    fontSize: 11,
    textAlign: 'right',
    marginTop: 4,
  },
  submitButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0f766e',
    borderRadius: 12,
    marginTop: 12,
  },
  disabledButton: {
    opacity: 0.7,
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  reviewsHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  reviewCount: {
    color: '#0f766e',
    fontSize: 13,
    fontWeight: '700',
  },
  loading: {
    marginTop: 24,
  },
  messageText: {
    color: '#64748b',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    paddingVertical: 24,
  },
  reviewCard: {
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 14,
    padding: 15,
    marginBottom: 10,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  reviewAuthorBlock: {
    flex: 1,
    marginRight: 8,
  },
  reviewAuthor: {
    color: '#0f172a',
    fontSize: 14,
    fontWeight: '700',
  },
  reviewHotel: {
    color: '#64748b',
    fontSize: 12,
    marginTop: 2,
  },
  reviewDate: {
    color: '#94a3b8',
    fontSize: 11,
  },
  reviewRating: {
    color: '#f59e0b',
    fontSize: 16,
    marginTop: 6,
  },
  reviewComment: {
    color: '#334155',
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
  },
});
